// The child guard's sentinel on Linux: a tiny detached process that outlives the gateway only to
// clean up after it. The gateway holds this process's stdin and writes one line per event:
//   track <pid> <startTicks>   a server was started (`-`: it had already ended)
//   untrack <pid>              it and everything it left behind ended
//   clean                      the gateway is shutting down cleanly; nothing to do
// If stdin ends without "clean" (the gateway was killed by force), every tracked tree is ended.
// Its file name differs from the Windows one's because the package keeps both in one folder.
import { endTree, type TreeRoot } from './sessions.js';

const roots = new Map<number, TreeRoot>();
let clean = false;
let pending = '';

function handle(line: string): void {
  const [command, pid, startTicks] = line.trim().split(/\s+/);
  if (command === 'track' && pid && startTicks) {
    roots.set(Number(pid), { pid: Number(pid), startTicks: startTicks === '-' ? null : Number(startTicks) });
  } else if (command === 'untrack' && pid) {
    roots.delete(Number(pid));
  } else if (command === 'clean') {
    clean = true;
  }
}

// Only the end of the gateway ends this process.
for (const name of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(name, () => {});

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk: string) => {
  const lines = (pending + chunk).split('\n');
  pending = lines.pop() ?? '';
  lines.forEach(handle);
});
let finished = false;
const finish = () => {
  if (finished) return;
  finished = true;
  if (pending) handle(pending);
  const trees = clean ? [] : [...roots.values()];
  void Promise.allSettled(trees.map((root) => endTree(root, 0))).finally(() => process.exit(0));
};
process.stdin.on('end', finish);
process.stdin.on('error', finish);
