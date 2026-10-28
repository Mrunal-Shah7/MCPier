// The update notice (Sprint 8, decision record D-091): what the gateway knows about newer
// versions, for the dashboard, the CLI and doctor. Nothing here identifies the machine or user.
import type { InstallMode } from './install.js';

export interface UpdateStatus {
  /** `settings.updateCheck` (on unless set to false): with it off, no request is ever made. */
  enabled: boolean;
  /** The running version. */
  current: string;
  mode: InstallMode;
  /** The newest version found at the last successful check (the running one when it is newest). */
  latest?: string;
  /** When the last check ran (ISO 8601), successful or not. */
  checkedAt?: string;
  /** The version dismissed in the dashboard header. */
  dismissed?: string;
  /** A newer version exists. */
  available: boolean;
  /** The header notice shows: a newer version that was not dismissed. */
  notice: boolean;
  /** How to update in this install mode (MCPier never updates itself). */
  command: string;
  /** Why checks cannot run here at all, when that is so (a gateway under the test guard). */
  note?: string;
}

/** `GET` the state; `POST check` asks the registry now; `POST dismiss { version }`. */
export const UPDATE_PATHS = {
  status: '/api/update',
  check: '/api/update/check',
  dismiss: '/api/update/dismiss',
} as const;
