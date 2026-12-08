// A tool's name as people read it everywhere (Quiet console): `server / tool`, so two servers'
// tools with the same name never look alike. The server part is muted; the gateway's full name
// (`server__tool`) is the tooltip; screen readers hear "tool on server".
import { splitFullToolName } from '@mcpier/shared';
import { cn } from '@/lib/utils';

export function ToolName({ fullName, className }: { fullName: string; className?: string }) {
  const parts = splitFullToolName(fullName);
  return (
    <span className={cn('min-w-0 truncate font-mono', className)} title={fullName}>
      {parts ? (
        <>
          <span aria-hidden="true">
            <span className="text-muted-foreground">{parts.server} / </span>
            <span>{parts.tool}</span>
          </span>
          <span className="sr-only">
            {parts.tool} on {parts.server}
          </span>
        </>
      ) : (
        fullName
      )}
    </span>
  );
}
