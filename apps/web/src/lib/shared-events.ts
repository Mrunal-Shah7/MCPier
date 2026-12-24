// One event stream for all the dashboard's tabs. A browser opens at most six connections to one
// address over HTTP/1.1, and every open stream holds one: with six tabs, the seventh request (any
// page, any click) waited for ever. So the tabs share one: the tab that holds the Web Lock keeps the
// stream and passes each event on over a BroadcastChannel; when it closes, the next tab takes over.
import type { GatewayEvent } from '@mcpier/shared';
import { createLiveEvents, type LiveEvents, type StreamState } from './events';

const NAME = 'mcpier-events';
/** A stream that opens later than this after the page may have missed a change to what it fetched. */
const LATE_OPEN_MS = 250;

type Message =
  | { kind: 'hello' }
  | { kind: 'state'; state: StreamState }
  | { kind: 'event'; event: GatewayEvent }
  | { kind: 'reconnect' }
  | { kind: 'unauthorized' };

export interface SharedEventsParts {
  locks: Pick<LockManager, 'request'>;
  channel: () => Pick<BroadcastChannel, 'postMessage' | 'close'> & {
    onmessage: ((event: MessageEvent) => void) | null;
  };
  source: () => LiveEvents;
}

/** Whether this browser has what sharing needs (a page on 127.0.0.1 counts as secure). */
export const canShareEvents = () =>
  typeof navigator !== 'undefined' && Boolean(navigator.locks) && typeof BroadcastChannel !== 'undefined';

export function createSharedLiveEvents(
  parts: SharedEventsParts = {
    locks: navigator.locks,
    channel: () => new BroadcastChannel(NAME),
    source: () => createLiveEvents(),
  },
): LiveEvents {
  const listeners = new Set<(event: GatewayEvent) => void>();
  const stateListeners = new Set<(state: StreamState) => void>();
  const reconnectListeners = new Set<() => void>();
  const unauthorizedListeners = new Set<() => void>();
  let state: StreamState = 'stopped';
  /** Ends the current run: gives the lock (or the wait for it) up and closes the channel. */
  let end: (() => void) | undefined;

  const setState = (next: StreamState) => {
    if (next === state) return;
    state = next;
    for (const listener of stateListeners) listener(next);
  };

  const run = () => {
    const channel = parts.channel();
    const waiting = new AbortController();
    let source: LiveEvents | undefined;
    let release: (() => void) | undefined;
    let ended = false;
    /** This tab showed live data before: what it missed meanwhile is fetched again. */
    let wasOpen = false;
    const begun = Date.now();
    const post = (message: Message) => channel.postMessage(message);
    const reconnected = () => {
      for (const listener of reconnectListeners) listener();
    };
    const opened = () => {
      if (wasOpen) return;
      wasOpen = true;
      // Joined after its pages were fetched: anything in between is caught up with.
      reconnected();
    };

    channel.onmessage = ({ data }: MessageEvent) => {
      const message = data as Message;
      if (source) {
        if (message.kind === 'hello') post({ kind: 'state', state: source.state });
        return;
      }
      if (message.kind === 'state') {
        setState(message.state === 'stopped' ? 'reconnecting' : message.state);
        if (message.state === 'open') opened();
      } else if (message.kind === 'event') for (const listener of listeners) listener(message.event);
      else if (message.kind === 'reconnect') reconnected();
      else if (message.kind === 'unauthorized') for (const listener of unauthorizedListeners) listener();
    };

    setState('connecting');
    void parts.locks
      .request(NAME, { signal: waiting.signal }, async () => {
        if (ended) return;
        const stream = parts.source();
        source = stream;
        stream.subscribe((event) => {
          for (const listener of listeners) listener(event);
          post({ kind: 'event', event });
        });
        stream.onState((next) => {
          if (ended) return;
          setState(next);
          post({ kind: 'state', state: next });
          // Taking over from a tab that closed, or opened late (a busy computer, a wait for the
          // lock): this one's data may be a moment old.
          if (next === 'open' && (wasOpen || Date.now() - begun > LATE_OPEN_MS)) reconnected();
          if (next === 'open') wasOpen = true;
        });
        stream.onReconnect(() => post({ kind: 'reconnect' }));
        stream.onUnauthorized(() => {
          post({ kind: 'unauthorized' });
          for (const listener of unauthorizedListeners) listener();
        });
        stream.start();
        await new Promise<void>((resolve) => (release = resolve));
      })
      .catch(() => {
        // Stopped while waiting for its turn.
      });
    post({ kind: 'hello' });

    return () => {
      ended = true;
      channel.onmessage = null;
      waiting.abort();
      source?.stop();
      release?.();
      channel.close();
    };
  };

  return {
    get state() {
      return state;
    },
    start() {
      end ??= run();
    },
    stop() {
      end?.();
      end = undefined;
      setState('stopped');
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onState(listener) {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },
    onReconnect(listener) {
      reconnectListeners.add(listener);
      return () => reconnectListeners.delete(listener);
    },
    onUnauthorized(listener) {
      unauthorizedListeners.add(listener);
      return () => unauthorizedListeners.delete(listener);
    },
  };
}
