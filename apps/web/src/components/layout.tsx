import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { Dialog as DialogPrimitive } from '@animate-ui/react/primitives/radix-ui';
import { SESSION_API_PATHS, type StatusResponse } from '@mcpier/shared';
import { api } from '@/lib/api';
import {
  ChartNoAxesCombinedIcon,
  CableIcon,
  ChevronRightIcon,
  KeyRoundIcon,
  LayersIcon,
  ScrollTextIcon,
  LogOutIcon,
  MoonIcon,
  PanelLeftIcon,
  ServerIcon,
  SettingsIcon,
  SunIcon,
  TriangleAlertIcon,
  WrenchIcon,
} from 'lucide-react';
import { useStreamState } from '@/lib/live';
import { useServers } from '@/lib/queries';
import { oppositeTheme, useResolvedTheme, useSavedTheme, useSaveTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { CopyButton } from '@/components/common';
import { CommandPalette, QuickSearchButton } from '@/components/command-palette';
import { GatewayArt, LogoMark } from '@/components/brand';
import { Notifications } from '@/components/notifications';
import { RefreshButton } from '@/components/refresh-button';

type NavItem = { to: string; label: string; icon: typeof ServerIcon; count?: 'servers' | 'tools' };

// Grouped by job: run the gateway, watch what it does, set it up.
const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Gateway',
    items: [
      { to: '/servers', label: 'Servers', icon: ServerIcon, count: 'servers' },
      { to: '/profiles', label: 'Profiles', icon: LayersIcon },
      { to: '/tools', label: 'Tools', icon: WrenchIcon, count: 'tools' },
    ],
  },
  {
    group: 'Activity',
    items: [
      { to: '/calls', label: 'Calls', icon: ScrollTextIcon },
      { to: '/usage', label: 'Usage', icon: ChartNoAxesCombinedIcon },
    ],
  },
  {
    group: 'Setup',
    items: [
      { to: '/clients', label: 'Clients', icon: CableIcon },
      { to: '/secrets', label: 'Secrets', icon: KeyRoundIcon },
      { to: '/settings', label: 'Settings', icon: SettingsIcon },
    ],
  },
];

const JUMP_PAGES = NAV.flatMap(({ items }) => items.map(({ to, label }) => ({ to, label })));

function liveLabel(state: ReturnType<typeof useStreamState>): string {
  return state === 'open' ? 'Live updates' : state === 'reconnecting' ? 'Reconnecting…' : 'Connecting…';
}

function LiveDot({ state }: { state: ReturnType<typeof useStreamState> }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'size-[7px] shrink-0 rounded-full',
        state === 'open'
          ? 'bg-tone-ok shadow-[0_0_0_3px_rgba(22,184,133,0.1)]'
          : state === 'reconnecting'
            ? 'bg-tone-warn animate-pulse'
            : 'bg-tone-off',
      )}
    />
  );
}

function ConnectionIndicator() {
  const state = useStreamState();
  const label = liveLabel(state);
  return (
    <span
      className="text-muted-foreground inline-flex items-center gap-2 text-xs font-medium"
      role="status"
      aria-label={`Live updates: ${state === 'open' ? 'Live' : label}`}
    >
      <LiveDot state={state} />
      {label}
    </span>
  );
}

/**
 * Signs this browser out: its session ends and the gateway clears its HTTP-only cookie. Then the
 * page reloads into the not-signed-in page. A fetch, not a form: with `Referrer-Policy: no-referrer`
 * the browser sends `Origin: null` on a form POST, which the gateway's Origin check refuses.
 */
async function signOut(): Promise<void> {
  await api.post(SESSION_API_PATHS.signout).catch(() => {});
  window.location.assign('/');
}

/** Shown on every page while config.json on disk is invalid (D-027). */
export function ConfigProblemBanner({ problem }: { problem: StatusResponse['configProblem'] }) {
  if (!problem) return null;
  return (
    <div
      role="alert"
      aria-label="Config problem"
      className="border-tone-warn/35 bg-tone-warn-soft text-tone-warn-text mb-4 flex flex-wrap items-start gap-x-2.5 gap-y-1 rounded-[9px] border px-[15px] py-[13px] text-[13px]"
    >
      <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="m-0 font-semibold">config.json has problems</p>
        <ul className="wrap-anywhere mt-1 list-none p-0 font-mono text-xs">
          {problem.problems.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
      <span className="text-xs">Changes paused until {problem.file} is fixed</span>
    </div>
  );
}

/**
 * Shown on every page while the config in use has parts MCPier ignores (a bad profile, a profile
 * naming a server that does not exist). Unlike a config problem, nothing is paused.
 */
export function ConfigWarningsBanner({ warnings }: { warnings: StatusResponse['configWarnings'] }) {
  if (!warnings) return null;
  return (
    <div
      role="status"
      aria-label="Config warnings"
      className="border-tone-warn/35 bg-tone-warn-soft text-tone-warn-text mb-4 flex flex-wrap items-start gap-x-2.5 gap-y-1 rounded-[9px] border px-[15px] py-[13px] text-[13px]"
    >
      <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="m-0 font-semibold">config.json has parts MCPier ignores</p>
        <ul className="wrap-anywhere mt-1 list-none p-0 font-mono text-xs">
          {warnings.problems.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
      <span className="text-xs">Everything else applies</span>
    </div>
  );
}

function ThemeSwitch() {
  const theme = useResolvedTheme();
  const saveTheme = useSaveTheme();
  useSavedTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={`Switch to ${next} theme`}
      title="Switch theme"
      onClick={() => saveTheme(oppositeTheme())}
    >
      {theme === 'dark' ? (
        <SunIcon aria-hidden="true" className="size-[18px]" />
      ) : (
        <MoonIcon aria-hidden="true" className="size-[18px]" />
      )}
    </Button>
  );
}

/** The sidebar's contents: brand, quick search, grouped navigation, the gateway card, sign out. */
function SidebarContent({
  status,
  countOf,
  onSearch,
}: {
  status: StatusResponse;
  countOf: (kind: NavItem['count']) => number | undefined;
  onSearch: () => void;
}) {
  const endpoint = `http://127.0.0.1:${status.port}/mcp`;
  const state = useStreamState();
  return (
    <div className="flex h-full flex-col px-[15px]">
      <Link
        to="/servers"
        aria-label="MCPier"
        className="text-foreground flex h-[76px] shrink-0 items-center gap-[7px] px-[9px] text-[22px] font-[680] tracking-[-1px] max-[800px]:h-[65px]"
      >
        <LogoMark className="size-[38px]" />
        MCPier
      </Link>
      <QuickSearchButton onOpen={onSearch} />
      <nav aria-label="Main" className="flex flex-col">
        {NAV.map(({ group, items }) => (
          <div key={group}>
            <div className="text-faint mx-[11px] mt-[25px] mb-2 text-[10.5px] font-[620] tracking-[1.2px] uppercase max-[800px]:mt-[17px] max-[800px]:mb-1.5">
              {group}
            </div>
            {items.map(({ to, label, icon: Icon, count }) => {
              const value = countOf(count);
              return (
                <NavLink
                  key={to}
                  to={to}
                  className={({ isActive }) =>
                    cn(
                      'motion-control my-0.5 flex h-[38px] items-center gap-[11px] rounded-lg px-[11px] text-[13.5px] whitespace-nowrap max-[800px]:h-[35px]',
                      isActive
                        ? 'bg-sidebar-accent text-brand-text font-[610] [&>svg]:text-brand-text'
                        : 'text-body hover:bg-line font-medium [&>svg]:text-muted-foreground',
                    )
                  }
                >
                  <Icon className="size-[18px] shrink-0" strokeWidth={1.85} aria-hidden="true" />
                  {label}
                  {value !== undefined ? (
                    <span className="ml-auto pl-2 text-[11.5px] font-[520] tabular-nums">{value}</span>
                  ) : null}
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="mt-auto pt-[22px] max-[800px]:pt-3.5">
        <section
          aria-label="Gateway"
          className="border-border from-card to-brand-wash overflow-hidden rounded-xl border bg-gradient-to-br from-20% to-80% shadow-card"
        >
          <GatewayArt className="h-[89px] max-[800px]:h-[73px]" />
          <div className="px-3 pt-2 pb-3 text-[13px] max-[800px]:pt-1">
            <div className="mb-[3px] flex items-center gap-2">
              <LiveDot state={state} />
              <b className="font-semibold">{state === 'open' ? 'Gateway online' : liveLabel(state)}</b>
            </div>
            <div className="flex items-center justify-between gap-2">
              <code className="text-muted-foreground min-w-0 truncate text-[11px]" title={endpoint}>
                127.0.0.1:{status.port}
              </code>
              <span className="flex items-center gap-1">
                <span className="text-muted-foreground text-[10px]">v{status.version}</span>
                <CopyButton text={endpoint} label="Copy the endpoint URL" iconOnly />
              </span>
            </div>
          </div>
        </section>
        <div className="flex h-[58px] items-center pr-[5px] max-[800px]:h-12">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            onClick={() => void signOut()}
          >
            <LogOutIcon aria-hidden="true" className="size-[15px]" />
            Sign out
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Below 1024 px the sidebar is a drawer, opened from the header's panel button. */
function MobileNav({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Open menu" className="lg:hidden">
          <PanelLeftIcon aria-hidden="true" className="size-[18px]" />
        </Button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          data-slot="sheet-overlay"
          className="data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-[#11142e]/30"
        />
        <DialogPrimitive.Content
          data-slot="sheet-content"
          aria-describedby={undefined}
          className="bg-side data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left fixed inset-y-0 left-0 z-50 w-[224px] max-w-[85vw] overflow-y-auto border-r"
        >
          <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Where the page sits, for the header: its group, then its page (a link when deeper). */
function Breadcrumb() {
  const { pathname } = useLocation();
  const found = NAV.flatMap(({ group, items }) => items.map((item) => ({ group, ...item }))).find(
    (item) => pathname === item.to || pathname.startsWith(`${item.to}/`),
  );
  if (!found) return null;
  const deeper = pathname !== found.to;
  return (
    <nav
      aria-label="Breadcrumb"
      className="text-muted-foreground flex min-w-0 items-center gap-[11px] text-[13px]"
    >
      <span className="max-sm:hidden">{found.group}</span>
      <ChevronRightIcon aria-hidden="true" className="size-3.5 shrink-0 max-sm:hidden" />
      {deeper ? (
        <Link to={found.to} className="text-foreground hover:text-brand-text truncate font-[550]">
          {found.label}
        </Link>
      ) : (
        <strong className="truncate font-[550]" aria-current="page">
          {found.label}
        </strong>
      )}
    </nav>
  );
}

export function Layout({ status, children }: { status: StatusResponse; children: ReactNode }) {
  const servers = useServers();
  const toolCount = servers.data?.servers.reduce((sum, server) => sum + server.tools.total, 0);
  const countOf = (kind: NavItem['count']) =>
    kind === 'servers' ? status.servers.configured : kind === 'tools' ? toolCount : undefined;
  const location = useLocation();
  const [searching, setSearching] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const openSearch = () => setSearching(true);

  return (
    <div
      className={cn(
        'grid min-h-svh grid-cols-1',
        !collapsed && 'lg:grid-cols-[224px_minmax(0,1fr)] min-[1550px]:grid-cols-[245px_minmax(0,1fr)]',
      )}
    >
      <aside
        className={cn('bg-sidebar border-sidebar-border hidden min-w-0 border-r', !collapsed && 'lg:block')}
      >
        <div className="sticky top-0 h-svh overflow-y-auto">
          <SidebarContent status={status} countOf={countOf} onSearch={openSearch} />
        </div>
      </aside>
      <CommandPalette pages={JUMP_PAGES} open={searching} onOpenChange={setSearching} />
      <div className="flex min-w-0 flex-col">
        <header className="bg-background/85 sticky top-0 z-10 flex h-[60px] items-center gap-[13px] border-b px-4 backdrop-blur max-md:h-[54px] max-md:gap-1.5 md:px-8">
          <MobileNav>
            <SidebarContent status={status} countOf={countOf} onSearch={openSearch} />
          </MobileNav>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={collapsed ? 'Show the sidebar' : 'Hide the sidebar'}
            aria-pressed={collapsed}
            title="Toggle sidebar"
            className="hidden lg:inline-flex"
            onClick={() => setCollapsed((value) => !value)}
          >
            <PanelLeftIcon aria-hidden="true" className="size-[18px]" />
          </Button>
          <span aria-hidden="true" className="bg-border mx-1 h-[18px] w-px max-md:hidden" />
          <div className="min-w-0 flex-1">
            <Breadcrumb />
          </div>
          <span className="max-md:hidden">
            <ConnectionIndicator />
          </span>
          <span aria-hidden="true" className="bg-border mx-1 h-[18px] w-px max-md:hidden" />
          <QuickSearchButton onOpen={openSearch} compact className={collapsed ? undefined : 'lg:hidden'} />
          <RefreshButton />
          <Notifications status={status} />
          <ThemeSwitch />
        </header>
        <main className="mx-auto w-full max-w-[1550px] flex-1 px-4 pt-[30px] pb-[54px] max-md:pt-[21px] md:px-[clamp(25px,3vw,54px)]">
          <ConfigProblemBanner problem={status.configProblem} />
          <ConfigWarningsBanner warnings={status.configWarnings} />
          {/* Each page fades in and rises; its sections follow one after another. */}
          <div key={location.pathname} className="motion-page">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
