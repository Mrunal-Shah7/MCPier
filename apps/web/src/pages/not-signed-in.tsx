import { CopyButton } from '@/components/common';

/** Shown to a browser that is not signed in (or was signed out). Says nothing about the gateway beyond this. */
export function NotSignedIn() {
  return (
    <main className="grid min-h-svh place-items-center px-4">
      <div className="bg-card flex w-full max-w-[420px] flex-col gap-4 rounded-xl border px-7 py-8">
        <span
          aria-hidden="true"
          className="bg-brand text-primary-foreground grid size-10 place-items-center rounded-lg text-base font-bold"
        >
          M
        </span>
        <div className="space-y-1.5">
          <p className="text-faint m-0 text-xs font-medium tracking-[0.08em] uppercase">Not signed in</p>
          <h1 className="m-0 text-lg font-semibold">Sign this browser in to MCPier</h1>
          <p className="text-muted-foreground m-0 text-sm">
            The dashboard only opens from your own computer. Run this in a terminal and MCPier opens a
            signed-in tab:
          </p>
        </div>
        <div className="flex items-center gap-2">
          <pre className="bg-panel-2 m-0 min-w-0 flex-1 rounded-lg border px-3.5 py-2 font-mono text-sm">
            mcpier open
          </pre>
          <CopyButton text="mcpier open" label="Copy the command" />
        </div>
        <p className="text-faint m-0 text-xs">
          MCPier isn’t running? Start it with <code className="font-mono">mcpier start</code>, or turn on
          Start with Windows in Settings.
        </p>
      </div>
    </main>
  );
}
