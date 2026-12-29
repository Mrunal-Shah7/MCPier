// "Update now" (change 049): asks, tells the gateway to install the version it found, and follows it
// through the restart. The new version brings its own dashboard, so the page is loaded again at the end.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { DownloadIcon } from 'lucide-react';
import { UPDATE_PATHS, type UpdateStatus } from '@mcpier/shared';
import { api, describeError } from '@/lib/api';
import { useUpdateStatus } from '@/lib/update';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/components/toaster';

const POLL_MS = 1500;
/** After this long without an answer the dialog says what to do; it goes on asking. */
const LOST_MS = 4 * 60_000;
/** A result this young was made by the update this page comes from. */
const JUST_NOW_MS = 30_000;

/** The version that answers, or undefined while MCPier restarts. */
async function answeringVersion(): Promise<string | undefined> {
  try {
    const response = await fetch('/healthz', { cache: 'no-store' });
    return response.ok ? ((await response.json()) as { version?: string }).version : undefined;
  } catch {
    return undefined;
  }
}

interface Phase {
  name: 'ask' | 'installing' | 'restarting' | 'failed';
  /** Why it failed. */
  reason?: string;
}

function UpdateDialog({ update, onClose }: { update: UpdateStatus; onClose: () => void }) {
  // As they were when the dialog opened: the status changes under it.
  const [{ version, from, before }] = useState({
    version: update.install?.version ?? update.latest!,
    from: update.current,
    before: update.last?.at,
  });
  const [phase, setPhase] = useState<Phase>(
    update.install?.state ? { name: update.install.state } : { name: 'ask' },
  );
  const [lost, setLost] = useState(false);
  const working = phase.name === 'installing' || phase.name === 'restarting';
  useEffect(() => {
    if (!working) return;
    let ended = false;
    let silentSince: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      const answering = await answeringVersion();
      if (ended) return;
      if (answering === version) {
        window.location.reload();
        return;
      }
      if (answering === undefined) {
        setPhase({ name: 'restarting' });
        silentSince ??= Date.now();
        setLost(Date.now() - silentSince > LOST_MS);
      } else {
        silentSince = undefined;
        setLost(false);
        const status = await api.get<UpdateStatus>(UPDATE_PATHS.status).catch(() => undefined);
        if (ended) return;
        if (status?.last && status.last.at !== before && !status.last.ok) {
          setPhase({ name: 'failed', reason: status.last.error ?? 'No reason was given.' });
          return;
        }
        if (status?.install?.state) setPhase({ name: status.install.state });
      }
      timer = setTimeout(() => void look(), POLL_MS);
    };
    void look();
    return () => {
      ended = true;
      clearTimeout(timer);
    };
  }, [working, version, before]);

  const begin = async () => {
    setPhase({ name: 'installing' });
    try {
      await api.post(UPDATE_PATHS.install, { version });
    } catch (error) {
      setPhase({ name: 'failed', reason: describeError(error).message });
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && (!working || lost) && onClose()}>
      <DialogContent className="sm:max-w-lg" showCloseButton={!working || lost}>
        <DialogHeader>
          <DialogTitle>
            {phase.name === 'failed'
              ? 'MCPier was not updated'
              : working
                ? `Updating MCPier to ${version}`
                : `Update MCPier to ${version}?`}
          </DialogTitle>
          <DialogDescription>
            {phase.name === 'failed'
              ? `Version ${from} is running, with everything as it was.`
              : 'It is installed while MCPier keeps working. Then MCPier and its servers restart: calls that are running are cut off, and clients connect again by themselves.'}
          </DialogDescription>
        </DialogHeader>
        {phase.name === 'failed' ? (
          <p role="alert" className="text-tone-bad-text wrap-anywhere m-0 text-sm">
            {phase.reason}
          </p>
        ) : null}
        {working ? (
          <p role="status" className="m-0 text-sm font-medium">
            {phase.name === 'installing'
              ? `Installing ${version}… This can take a minute.`
              : 'Restarting… The dashboard comes back by itself.'}
          </p>
        ) : null}
        {lost ? (
          <p role="alert" className="m-0 text-sm">
            MCPier does not answer at this address. Run <code className="font-mono text-xs">mcpier open</code>{' '}
            in a terminal: it starts MCPier when it is not running, and opens the dashboard, also when its
            port was changed.
          </p>
        ) : null}
        {working ? null : (
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {phase.name === 'failed' ? 'Close' : 'Cancel'}
            </Button>
            {phase.name === 'ask' ? (
              <Button type="button" onClick={() => void begin()}>
                Update now
              </Button>
            ) : null}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

const UpdateContext = createContext<{ updating: boolean; open: (update: UpdateStatus) => void }>({
  updating: false,
  open: () => {},
});

/** Holds the dialog above the pages: what shows the button goes away once the new version answers. */
export function UpdateProvider({ children }: { children: ReactNode }) {
  const [update, setUpdate] = useState<UpdateStatus>();
  return (
    <UpdateContext.Provider value={{ updating: update !== undefined, open: setUpdate }}>
      {children}
      {update ? <UpdateDialog update={update} onClose={() => setUpdate(undefined)} /> : null}
    </UpdateContext.Provider>
  );
}

/** The button, where MCPier can update itself; else nothing (the command stands beside it). */
export function UpdateButton({ update }: { update: UpdateStatus }) {
  const { open } = useContext(UpdateContext);
  if (!update.install?.possible || !update.available) return null;
  return (
    <Button type="button" size="sm" onClick={() => open(update)}>
      <DownloadIcon aria-hidden="true" />
      {update.install.state ? 'Updating…' : 'Update now'}
    </Button>
  );
}

let told = false;
/** Tells once, on the first page of a new version, that the update worked. */
export function useUpdatedNotice(): void {
  const { notify } = useToast();
  const { updating } = useContext(UpdateContext);
  const update = useUpdateStatus().data;
  useEffect(() => {
    const last = update?.last;
    // The page with the dialog is still the old one: it is loaded again in a moment.
    if (told || updating || !last?.ok || last.to !== update?.current) return;
    if (Date.now() - Date.parse(last.at) > JUST_NOW_MS) return;
    told = true;
    notify('success', `MCPier updated to ${last.to}`);
  }, [update, updating, notify]);
}
