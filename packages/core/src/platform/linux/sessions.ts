// Which processes belong to a server on Linux. MCPier starts each server as the leader of a session
// of its own, whose id is its process id. A child stays in that session whatever its parent or
// process group, also after its launcher has ended, unless it asks for a session of its own.
import { readdirSync, readFileSync } from 'node:fs';

export interface ProcessStat {
  pid: number;
  /** `Z` and `X` have ended; only their parent has not looked yet. */
  state: string;
  ppid: number;
  session: number;
  /** Clock ticks since the machine started: never a time of day, which can be set. */
  startTicks: number;
}

/** The first process of a tree MCPier wants to end. */
export interface TreeRoot {
  pid: number;
  /**
   * When it started: a process with this id and another start is not ours. Null: it had already
   * ended when MCPier looked, so any process with this id is not ours. Undefined: not known to
   * the caller (`mcpier stop` ends a gateway another command started).
   */
  startTicks?: number | null;
}

/** Reads `/proc/<pid>/stat`. The name in it may hold spaces and brackets: the fields follow the last `)`. */
export function parseStat(text: string): ProcessStat | undefined {
  const fields = text
    .slice(text.lastIndexOf(')') + 1)
    .trim()
    .split(/\s+/);
  const pid = Number.parseInt(text, 10);
  // Counted from field 3 of the file (`man proc_pid_stat`): state, parent, group, session, … start (22).
  const [state, ppid, , session] = fields;
  const startTicks = Number(fields[19]);
  if (!Number.isInteger(pid) || !state || !Number.isInteger(startTicks)) return undefined;
  return { pid, state, ppid: Number(ppid), session: Number(session), startTicks };
}

export function readStat(pid: number): ProcessStat | undefined {
  try {
    return parseStat(readFileSync(`/proc/${pid}/stat`, 'utf8'));
  } catch {
    return undefined;
  }
}

function readTable(): ProcessStat[] {
  return readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name))
    .flatMap((name) => readStat(Number(name)) ?? []);
}

export const hasEnded = (stat: ProcessStat) => stat.state === 'Z' || stat.state === 'X';

/**
 * Every process of the tree in `table`: the session the root leads, and the descendants of those by
 * parent id. When the root leads no session (a gateway in the foreground), only the root and its
 * descendants: its session is then the user's own shell. `known` holds what was found before, so a
 * process whose parent has just been ended is not lost.
 */
export function treeOf(
  root: TreeRoot,
  table: readonly ProcessStat[],
  known: ReadonlyMap<number, number> = new Map(),
): ProcessStat[] {
  const leader = table.find((stat) => stat.pid === root.pid);
  const reused = leader && root.startTicks !== undefined && leader.startTicks !== root.startTicks;
  const found = new Set(table.filter((stat) => known.get(stat.pid) === stat.startTicks));
  if (!reused) {
    // Without a leader, the members are ours: the kernel gives out no id that a session still has.
    if (leader && leader.session !== root.pid) found.add(leader);
    else for (const stat of table) if (stat.session === root.pid) found.add(stat);
  }
  const children = Map.groupBy(table, (stat) => stat.ppid);
  // A set grows while it is walked, so this reaches every generation.
  for (const stat of found) for (const child of children.get(stat.pid) ?? []) found.add(child);
  return [...found].filter((stat) => !hasEnded(stat));
}

/** The file name of the helper that ends servers after MCPier was killed: it must outlive a gateway. */
export const SENTINEL_FILE = 'sentinel-linux.js';

function isSentinel(pid: number): boolean {
  try {
    const args = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
    return args.some((arg) => arg.endsWith(`/${SENTINEL_FILE}`));
  } catch {
    return false;
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** How long ending a tree by force may take. */
const KILL_TIMEOUT_MS = 5000;

/**
 * Ends the tree: SIGTERM and up to `graceMs`, then SIGKILL until none is left. Resolves false when
 * something is still there after that.
 */
export async function endTree(root: TreeRoot, graceMs: number): Promise<boolean> {
  const known = new Map<number, number>();
  const left = () => {
    const alive = treeOf(root, readTable(), known).filter((stat) => !isSentinel(stat.pid));
    for (const stat of alive) known.set(stat.pid, stat.startTicks);
    return alive;
  };
  const signal = (stats: ProcessStat[], name: NodeJS.Signals) => {
    for (const { pid } of stats) {
      try {
        process.kill(pid, name);
      } catch {
        // It ended meanwhile; or it runs as another user, and the loop below reports it.
      }
    }
  };

  let alive = left();
  if (graceMs > 0 && alive.length > 0) {
    signal(alive, 'SIGTERM');
    for (const end = Date.now() + graceMs; alive.length > 0 && Date.now() < end; alive = left()) {
      await pause(20);
    }
  }
  for (const end = Date.now() + KILL_TIMEOUT_MS; alive.length > 0; alive = left()) {
    if (Date.now() > end) return false;
    signal(alive, 'SIGKILL');
    await pause(10);
  }
  return true;
}
