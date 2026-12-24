// Asks before leaving a page with unsaved changes (the JSON editor). React Router's blocker needs
// a data router, which the dashboard does not use (D-045), so this listens for what leaves the
// page: closing or reloading it (`beforeunload`), and clicks on links to another page.
import { useEffect } from 'react';

export const UNSAVED_MESSAGE = 'You have unsaved changes. Leave without saving?';

/** Pages with unsaved changes now (for what moves on without a link: quick search). */
let dirtyPages = 0;

/** Whether the user agrees to go to this path (asked only with unsaved changes, for another page). */
export function mayLeaveFor(to: string): boolean {
  if (dirtyPages === 0) return true;
  if (new URL(to, window.location.href).pathname === window.location.pathname) return true;
  return window.confirm(UNSAVED_MESSAGE);
}

export function useUnsavedGuard(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    // Capture phase: runs before the router's own link handler, which skips prevented events.
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || link.target === '_blank' || event.defaultPrevented) return;
      const next = new URL(link.href, window.location.href);
      if (next.origin !== window.location.origin) return;
      if (next.pathname === window.location.pathname) return;
      if (!window.confirm(UNSAVED_MESSAGE)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    dirtyPages++;
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      dirtyPages--;
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty]);
}
