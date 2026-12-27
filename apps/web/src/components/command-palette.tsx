// The jump box: Ctrl K (⌘K on a Mac) or a click opens a dialog that
// finds a page, an action (Add server, Run a script, Sign in to a server…), a server or a tool
// and goes there. Arrow keys move, Enter opens, Escape closes.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Dialog as DialogPrimitive } from '@animate-ui/react/primitives/radix-ui';
import { CornerDownLeftIcon, SearchIcon } from 'lucide-react';
import { useServers, useTools } from '@/lib/queries';
import { mayLeaveFor } from '@/lib/unsaved-guard';
import { cn } from '@/lib/utils';
import { ServerTile } from '@/components/server-tile';

export interface JumpPage {
  to: string;
  label: string;
}

interface Entry {
  key: string;
  label: string;
  kind: 'Page' | 'Action' | 'Server' | 'Tool';
  to: string;
  server?: string;
  /** More words it is found by (a tool's description). */
  extra?: string;
}

/** Things to do from anywhere: each opens the page where it is done. */
const ACTIONS: { label: string; to: string }[] = [
  { label: 'Add a server', to: '/servers/+new' },
  { label: 'Add a server from pasted JSON', to: '/servers/+new?tab=paste' },
  { label: 'Add a server from the MCP registry', to: '/servers/+new?tab=registry' },
  { label: 'Try a tool', to: '/tools?tab=try' },
  { label: 'Run a script', to: '/tools?tab=try&mode=script' },
  { label: 'Search tools as a model would', to: '/tools' },
  { label: 'Connect a client', to: '/clients' },
  { label: 'New profile', to: '/profiles/new' },
  { label: 'Add a skill', to: '/skills' },
  { label: 'Add a secret', to: '/secrets' },
];

/** At most this many tools are listed, and only once something is typed. */
const TOOL_LIMIT = 30;

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** The buttons that open the jump dialog: the sidebar's search box and the header's icon. */
export function QuickSearchButton({
  onOpen,
  compact = false,
  className,
}: {
  onOpen: () => void;
  compact?: boolean;
  className?: string;
}) {
  const shortcut = isMac() ? '⌘K' : 'Ctrl K';
  const label = `Jump to a page, server, tool or action (${shortcut})`;
  if (compact) {
    return (
      <button
        type="button"
        aria-label={label}
        title="Quick search"
        onClick={onOpen}
        className={cn(
          'text-muted-foreground hover:bg-panel-2 hover:text-foreground motion-control grid size-8 place-items-center rounded-lg',
          className,
        )}
      >
        <SearchIcon aria-hidden="true" className="size-[18px]" />
      </button>
    );
  }
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onOpen}
      className={cn(
        'border-line-2 bg-card text-muted-foreground hover:text-foreground shadow-control motion-control flex h-9 w-full min-w-0 shrink-0 items-center gap-2.5 rounded-lg border px-2.5 text-[13px]',
        className,
      )}
    >
      <SearchIcon aria-hidden="true" className="size-4 shrink-0" />
      <span className="flex-1 truncate text-left">Quick search</span>
      <kbd className="bg-panel-2 text-muted-foreground shrink-0 rounded-[5px] border px-1.5 font-sans text-[11px] whitespace-nowrap">
        {shortcut}
      </kbd>
    </button>
  );
}

/**
 * The jump dialog: Ctrl K (⌘K on a Mac) or a search button opens it. One instance per page,
 * owned by the layout, so the shortcut toggles it once.
 */
export function CommandPalette({
  pages,
  open,
  onOpenChange: setOpen,
}: {
  pages: JumpPage[];
  open: boolean;
  onOpenChange: (open: boolean | ((value: boolean) => boolean)) => void;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const servers = useServers();
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  // Every opening starts afresh, whatever opened it (the shortcut, a button).
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
  }, [open]);
  /** Moves the choice with the arrow keys and keeps it in view (the pointer never scrolls the list). */
  const moveTo = (index: number) => {
    setActive(index);
    listRef.current?.children[index]?.scrollIntoView?.({ block: 'nearest' });
  };

  const tools = useTools();
  const entries = useMemo<Entry[]>(() => {
    const serverList = servers.data?.servers ?? [];
    const all: Entry[] = [
      ...pages.map((page) => ({
        key: `page:${page.to}`,
        label: page.label,
        kind: 'Page' as const,
        to: page.to,
      })),
      ...ACTIONS.map((action) => ({
        key: `action:${action.to}`,
        label: action.label,
        kind: 'Action' as const,
        to: action.to,
      })),
      // A server waiting for a sign-in: its page has the Sign in button.
      ...serverList
        .filter((server) => server.status.state === 'needs_auth')
        .map((server) => ({
          key: `action:sign-in:${server.name}`,
          label: `Sign in to ${server.name}`,
          kind: 'Action' as const,
          to: `/servers/${encodeURIComponent(server.name)}`,
          server: server.name,
        })),
      ...serverList.map((server) => ({
        key: `server:${server.name}`,
        label: server.name,
        kind: 'Server' as const,
        to: `/servers/${encodeURIComponent(server.name)}`,
        server: server.name,
      })),
    ];
    const text = query.trim().toLowerCase();
    if (!text) return all;
    const words = text.split(/\s+/);
    const matches = (entry: Entry) => {
      const haystack = `${entry.label} ${entry.extra ?? ''}`.toLowerCase().replace(/__|_/g, ' ');
      const label = entry.label.toLowerCase();
      return words.every((word) => haystack.includes(word) || label.includes(word));
    };
    const toolEntries: Entry[] = (tools.data?.tools ?? []).map((tool) => ({
      key: `tool:${tool.fullName}`,
      label: tool.fullName,
      kind: 'Tool' as const,
      to: `/tools?tab=try&tool=${encodeURIComponent(tool.fullName)}`,
      server: tool.server,
      ...(tool.description ? { extra: tool.description } : {}),
    }));
    return [...all.filter(matches), ...toolEntries.filter(matches).slice(0, TOOL_LIMIT)];
  }, [pages, servers.data, tools.data, query]);

  const go = (entry: Entry | undefined) => {
    if (!entry || !mayLeaveFor(entry.to)) return;
    setOpen(false);
    void navigate(entry.to);
  };

  const icons = new Map(servers.data?.servers.map((server) => [server.name, server.icon]));

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          data-slot="dialog-overlay"
          className="fixed inset-0 z-50 bg-[#14162f]/30 backdrop-blur-[3px]"
        />
        <DialogPrimitive.Content
          data-slot="dialog-content"
          aria-describedby={undefined}
          className="bg-popover fixed top-[12vh] left-1/2 z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-[17px] border shadow-[0_25px_100px_rgba(18,18,44,0.25)]"
        >
          <DialogPrimitive.Title className="sr-only">Jump to</DialogPrimitive.Title>
          <div className="flex items-center gap-2 border-b px-4">
            <SearchIcon aria-hidden="true" className="text-muted-foreground size-4" />
            <input
              autoFocus
              role="combobox"
              aria-expanded="true"
              aria-controls="jump-results"
              aria-activedescendant={entries[active] ? `jump-${entries[active].key}` : undefined}
              aria-label="Page, server, tool or action"
              placeholder="Type a page, server, tool or action"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  moveTo(Math.max(0, Math.min(active + 1, entries.length - 1)));
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  moveTo(Math.max(active - 1, 0));
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  go(entries[active]);
                }
              }}
              className="h-12 flex-1 bg-transparent text-sm outline-none"
            />
          </div>
          <ul
            id="jump-results"
            role="listbox"
            aria-label="Results"
            ref={listRef}
            className="m-0 max-h-80 list-none overflow-y-auto p-1.5"
          >
            {entries.length === 0 ? (
              <li className="text-muted-foreground px-3 py-6 text-center text-sm">
                Nothing matches “{query}”.
              </li>
            ) : (
              entries.map((entry, index) => (
                <li
                  key={entry.key}
                  id={`jump-${entry.key}`}
                  role="option"
                  aria-selected={index === active}
                  onMouseMove={() => setActive(index)}
                  onClick={() => go(entry)}
                  className={cn(
                    'motion-control flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm',
                    index === active && 'bg-panel-3',
                  )}
                >
                  {entry.server ? (
                    <ServerTile name={entry.server} icon={icons.get(entry.server)} size="sm" />
                  ) : null}
                  <span className="flex-1 truncate">{entry.label}</span>
                  <span className="text-muted-foreground text-xs">{entry.kind}</span>
                  {index === active ? (
                    <CornerDownLeftIcon aria-hidden="true" className="text-muted-foreground size-3.5" />
                  ) : null}
                </li>
              ))
            )}
          </ul>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
