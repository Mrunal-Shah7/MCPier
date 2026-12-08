import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { Dialog as DialogPrimitive } from '@animate-ui/react/primitives/radix-ui';
import { SESSION_API_PATHS, type StatusResponse } from '@mcpier/shared';
import { api } from '@/lib/api';
import {
  ChartLineIcon,
  CableIcon,
  KeyRoundIcon,
  LayersIcon,
  ScrollTextIcon,
  LogOutIcon,
  MenuIcon,
  MoonIcon,
  ServerIcon,
  SettingsIcon,
  SunIcon,
  TriangleAlertIcon,
  WrenchIcon,
  XIcon,
} from 'lucide-react';
import { useDismissUpdate, useUpdateStatus } from '@/lib/update';
import { useStreamState } from '@/lib/live';
import { useServers } from '@/lib/queries';
import { oppositeTheme, useResolvedTheme, useSavedTheme, useSaveTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { CopyButton } from '@/components/common';
import { CommandPalette } from '@/components/command-palette';
import { needsAttention } from '@/pages/servers';

type NavItem = { to: string; label: string; icon: typeof ServerIcon; count?: 'servers' | 'tools' };

// Grouped by job (Quiet console): run the gateway, watch what it does, set it up.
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
      { to: '/usage', label: 'Usage', icon: ChartLineIcon },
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

const pill =
  'bg-card text-muted-foreground inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-xs whitespace-nowrap';

function ConnectionIndicator() {
  const state = useStreamState();
  const live = state === 'open';
  const label = live ? 'Live' : state === 'reconnecting' ? 'Reconnecting…' : 'Connecting…';
  return (
    <span className="inline-flex items-center gap-1.5" role="status" aria-label={`Live updates: ${label}`}>
      <span
        aria-hidden="true"
        className={cn(
          'size-1.5 rounded-full',
          live ? 'bg-tone-ok' : state === 'reconnecting' ? 'bg-tone-warn animate-pulse' : 'bg-tone-off',
        )}
      />
      {label} ·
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
      className="border-tone-warn/35 bg-tone-warn-soft text-tone-warn-text mb-4 flex flex-wrap items-start gap-x-2.5 gap-y-1 rounded-xl border px-3.5 py-2.5 text-[13px]"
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
      className="border-tone-warn/35 bg-tone-warn-soft text-tone-warn-text mb-4 flex flex-wrap items-start gap-x-2.5 gap-y-1 rounded-xl border px-3.5 py-2.5 text-[13px]"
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

/** A newer MCPier, in the header: the command on hover, dismissed per version (stored by the gateway). */
function UpdateNotice() {
  const update = useUpdateStatus();
  const dismiss = useDismissUpdate();
  if (!update.data?.notice || !update.data.latest) return null;
  const { latest, command } = update.data;
  return (
    <span
      role="status"
      aria-label={`MCPier ${latest} is available`}
      className={cn(pill, 'border-tone-info/40 text-tone-info-text bg-tone-info-soft pr-1')}
    >
      <Link to="/settings" className="hover:underline" title={`To update: ${command}`}>
        Update {latest}
      </Link>
      <button
        type="button"
        aria-label={`Dismiss the notice for ${latest}`}
        className="hover:bg-panel-2 grid size-4 place-items-center rounded-full"
        onClick={() => dismiss.mutate(latest)}
      >
        <XIcon aria-hidden="true" className="size-3" />
      </button>
    </span>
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
      onClick={() => saveTheme(oppositeTheme())}
    >
      {theme === 'dark' ? <SunIcon aria-hidden="true" /> : <MoonIcon aria-hidden="true" />}
    </Button>
  );
}

/** The sidebar's contents: brand, grouped navigation and the endpoint to copy. */
function SidebarContent({
  status,
  countOf,
}: {
  status: StatusResponse;
  countOf: (kind: NavItem['count']) => number | undefined;
}) {
  const endpoint = `http://127.0.0.1:${status.port}/mcp`;
  return (
    <div className="flex h-full flex-col px-3 py-4">
      <Link to="/servers" className="flex items-center gap-2.5 px-2 pt-1 pb-4">
        <span
          aria-hidden="true"
          className="bg-brand text-primary-foreground grid size-7 place-items-center rounded-lg text-[13px] font-bold"
        >
          M
        </span>
        <span className="font-semibold tracking-tight">MCPier</span>
        <span className="text-faint text-xs">{status.version}</span>
      </Link>
      <nav aria-label="Main" className="flex flex-col">
        {NAV.map(({ group, items }) => (
          <div key={group}>
            <div className="text-faint px-2.5 pt-4 pb-1.5 text-[11px] font-medium tracking-[0.08em] uppercase">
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
                      'motion-control relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm whitespace-nowrap',
                      isActive
                        ? 'motion-nav-active bg-sidebar-accent text-foreground before:bg-brand before:absolute before:top-2 before:bottom-2 before:-left-3 before:w-[3px] before:rounded-r-[3px] before:content-[""] [&>svg]:text-brand'
                        : 'text-muted-foreground hover:bg-panel-2 hover:text-foreground',
                    )
                  }
                >
                  <Icon className="size-4" aria-hidden="true" />
                  {label}
                  {value !== undefined ? (
                    <span className="text-faint ml-auto pl-2 text-xs tabular-nums">{value}</span>
                  ) : null}
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="min-h-6 flex-1" />
      <section aria-label="Your endpoint" className="bg-card flex flex-col gap-2 rounded-xl border p-3">
        <span className="text-muted-foreground text-xs">Your endpoint</span>
        <code className="text-xs break-all">{endpoint}</code>
        <CopyButton text={endpoint} label="Copy the endpoint URL" />
      </section>
    </div>
  );
}

/** Below md the sidebar is a drawer, opened from the header's menu button. */
function MobileNav({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <Button type="button" variant="outline" size="icon" aria-label="Open menu" className="md:hidden">
          <MenuIcon aria-hidden="true" />
        </Button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          data-slot="sheet-overlay"
          className="data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50"
        />
        <DialogPrimitive.Content
          data-slot="sheet-content"
          aria-describedby={undefined}
          className="bg-panel data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] overflow-y-auto border-r"
        >
          <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function Layout({ status, children }: { status: StatusResponse; children: ReactNode }) {
  const counts = status.servers.byStatus;
  const servers = useServers();
  const toolCount = servers.data?.servers.reduce((sum, server) => sum + server.tools.total, 0);
  const countOf = (kind: NavItem['count']) =>
    kind === 'servers' ? status.servers.configured : kind === 'tools' ? toolCount : undefined;
  const attention = servers.data
    ? servers.data.servers.filter(needsAttention).length
    : (counts.needs_auth ?? 0) + (counts.crashed ?? 0) + (counts.error ?? 0);
  const ready = counts.ready ?? 0;
  const location = useLocation();

  return (
    <div className="grid min-h-svh grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="bg-sidebar border-sidebar-border hidden min-w-0 border-r md:block">
        <div className="sticky top-0 h-svh overflow-y-auto">
          <SidebarContent status={status} countOf={countOf} />
        </div>
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="bg-background/50 sticky top-0 z-10 flex h-14 items-center gap-2 border-b px-4 backdrop-blur md:px-7">
          <MobileNav>
            <SidebarContent status={status} countOf={countOf} />
          </MobileNav>
          <div className="min-w-0 flex-1">
            <CommandPalette pages={JUMP_PAGES} />
          </div>
          <span className={cn(pill, 'hidden sm:inline-flex')} role="group" aria-label="Gateway health">
            <ConnectionIndicator />
            <span>
              {ready} of {status.servers.configured} ready
            </span>
          </span>
          {attention > 0 ? (
            <Link
              to="/servers?filter=attention"
              className={cn(
                pill,
                'motion-control border-tone-warn/40 text-tone-warn-text hover:bg-tone-warn-soft',
              )}
            >
              {attention} {attention === 1 ? 'needs' : 'need'} attention
            </Link>
          ) : null}
          <UpdateNotice />
          <ThemeSwitch />
          <Button type="button" variant="ghost" size="sm" onClick={() => void signOut()}>
            <LogOutIcon aria-hidden="true" />
            <span className="hidden sm:inline">Sign out</span>
          </Button>
        </header>
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-6 pb-12 md:px-7">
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
