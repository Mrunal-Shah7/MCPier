import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigationType,
  useParams,
} from 'react-router';
import { ApiError, onUnauthorized } from '@/lib/api';
import type { LiveEvents } from '@/lib/events';
import { LiveEventsProvider, useLiveUpdates } from '@/lib/live';
import { createQueryClient, useServers, useStatus } from '@/lib/queries';
import { ErrorMessage, LoadingRows } from '@/components/common';
import { ErrorBoundary } from '@/components/error-boundary';
import { Layout } from '@/components/layout';
import { ApprovalPrompts } from '@/components/approval-prompts';
import { ToastProvider } from '@/components/toaster';
import { UpdateProvider } from '@/components/update';
import { TooltipProvider } from '@/components/ui/tooltip';
import { NotSignedIn } from '@/pages/not-signed-in';
import { ServersPage } from '@/pages/servers';
import { ServerDetailPage } from '@/pages/server-detail';
import { AddServerPage, EditServerPage } from '@/pages/add-server';
import { SkillsPage } from '@/pages/skills';
import { ToolsPage } from '@/pages/tools';
import { SecretsPage } from '@/pages/secrets';
import { ClientsPage, ConnectRedirect } from '@/pages/clients';
import { ClientImportPage } from '@/pages/client-import';
import { SettingsPage } from '@/pages/settings';
import { CallLogPage } from '@/pages/call-log';
import { TesterRedirect } from '@/pages/tester';
import { UsagePage } from '@/pages/usage';
import { ProfileEditPage, ProfilesPage } from '@/pages/profiles';

/** Another page starts at its top (the browser's own Back keeps the place it had). */
function useScrollToTop(): string {
  const { pathname } = useLocation();
  const how = useNavigationType();
  useEffect(() => {
    if (how !== 'POP') document.documentElement.scrollTop = 0;
    // Only when the page changes, not its tabs or filters.
  }, [pathname]);
  return pathname;
}

/**
 * One server. `/servers/new` was the Add server page: it still is, unless a server is really named
 * "new" (the Add page is now `/servers/+new`, which no server name can be).
 */
function ServerRoute() {
  const { name } = useParams();
  const { search } = useLocation();
  const servers = useServers();
  if (name !== 'new') return <ServerDetailPage />;
  if (servers.isPending) return <LoadingRows label="Loading" />;
  return servers.data?.servers.some((server) => server.name === 'new') ? (
    <ServerDetailPage />
  ) : (
    <Navigate to={`/servers/+new${search}`} replace />
  );
}

/** Everything below the auth check: live updates, the layout and the pages. */
function SignedIn({ onSignedOut }: { onSignedOut: () => void }) {
  useLiveUpdates(onSignedOut);
  const status = useStatus();
  const page = useScrollToTop();
  if (!status.data) return null;
  return (
    <>
      <ApprovalPrompts />
      <Layout status={status.data}>
        <ErrorBoundary resetKey={page}>
          <Routes>
            <Route path="/" element={<Navigate to="/servers" replace />} />
            <Route path="/servers" element={<ServersPage />} />
            <Route path="/servers/+new" element={<AddServerPage />} />
            <Route path="/servers/:name" element={<ServerRoute />} />
            <Route path="/servers/:name/edit" element={<EditServerPage />} />
            <Route path="/profiles" element={<ProfilesPage />} />
            <Route path="/profiles/new" element={<ProfileEditPage />} />
            <Route path="/profiles/:name/edit" element={<ProfileEditPage />} />
            <Route path="/tools" element={<ToolsPage />} />
            <Route path="/skills" element={<SkillsPage />} />
            <Route path="/calls" element={<CallLogPage />} />
            <Route path="/usage" element={<UsagePage />} />
            <Route path="/tester" element={<TesterRedirect />} />
            <Route path="/secrets" element={<SecretsPage />} />
            <Route path="/clients" element={<ClientsPage />} />
            <Route path="/clients/:client/import" element={<ClientImportPage />} />
            <Route path="/connect" element={<ConnectRedirect />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<p className="text-muted-foreground">There is no page here.</p>} />
          </Routes>
        </ErrorBoundary>
      </Layout>
    </>
  );
}

/**
 * Checks /api/status first. Signed out (401) shows only the not-signed-in page and makes no
 * other request; nothing else mounts until the status check succeeds.
 */
export function AuthGate() {
  const status = useStatus();
  const [signedOut, setSignedOut] = useState(false);
  const markSignedOut = useCallback(() => setSignedOut(true), []);
  useEffect(() => onUnauthorized(markSignedOut), [markSignedOut]);

  if (signedOut || (status.error instanceof ApiError && status.error.unauthorized)) return <NotSignedIn />;
  if (status.isPending) {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <LoadingRows rows={2} label="Loading MCPier" />
      </div>
    );
  }
  if (status.error) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <ErrorMessage error={status.error} title="Cannot load the dashboard" />
      </div>
    );
  }
  return <SignedIn onSignedOut={markSignedOut} />;
}

export function Providers({
  client,
  events,
  children,
}: {
  client: QueryClient;
  events?: LiveEvents;
  children: ReactNode;
}) {
  return (
    <QueryClientProvider client={client}>
      <LiveEventsProvider events={events}>
        <TooltipProvider delayDuration={150}>
          <ToastProvider>
            <UpdateProvider>{children}</UpdateProvider>
          </ToastProvider>
        </TooltipProvider>
      </LiveEventsProvider>
    </QueryClientProvider>
  );
}

const client = createQueryClient();

export function App() {
  return (
    <Providers client={client}>
      <BrowserRouter>
        <ErrorBoundary>
          <AuthGate />
        </ErrorBoundary>
      </BrowserRouter>
    </Providers>
  );
}
