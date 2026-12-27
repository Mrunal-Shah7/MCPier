import { CopyButton } from '@/components/common';
import { GatewayArt, LogoMark } from '@/components/brand';

/** Shown to a browser that is not signed in (or was signed out). Says nothing about the gateway beyond this. */
export function NotSignedIn() {
  return (
    <main className="from-brand-soft to-side grid min-h-svh place-items-center bg-radial-[ellipse_at_top] to-70% px-4 py-6">
      <div className="bg-card shadow-card flex w-full max-w-[410px] flex-col gap-3.5 rounded-[13px] border p-[30px]">
        <div className="text-foreground flex h-11 items-center gap-[7px] text-[22px] font-[680] tracking-[-1px]">
          <LogoMark className="size-[38px]" />
          MCPier
        </div>
        <GatewayArt className="h-[117px] rounded-lg" />
        <div className="space-y-1.5">
          <p className="text-faint m-0 text-xs font-medium tracking-[0.08em] uppercase">Not signed in</p>
          <h1 className="m-0 text-[25px] leading-tight font-[650] tracking-[-1px]">
            Sign this browser in to MCPier
          </h1>
          <p className="text-muted-foreground m-0 text-sm leading-relaxed">
            The dashboard only opens from your own computer. Run this in a terminal and MCPier prints or opens
            a sign-in link:
          </p>
        </div>
        <div className="flex items-center gap-2">
          <pre className="bg-panel-2 m-0 min-w-0 flex-1 rounded-[9px] border px-3.5 py-2 font-mono text-[13px]">
            mcpier open
          </pre>
          <CopyButton text="mcpier open" label="Copy the command" />
        </div>
        <p className="text-muted-foreground m-0 text-[13px]">
          MCPier isn’t running? Start it with <code className="font-mono">mcpier start</code>, or let it start
          by itself: <code className="font-mono">mcpier autostart enable</code>.
        </p>
      </div>
    </main>
  );
}
