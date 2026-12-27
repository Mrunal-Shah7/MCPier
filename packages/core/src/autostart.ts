// What starts MCPier by itself, and how its status is read back (D-075). Shared by the CLI
// (`mcpier autostart`, `mcpier doctor`) and the gateway (the Settings page's status).
import { SYSTEM_WORDS, type AutostartResponse, type AutostartStatus } from '@mcpier/shared';
import { getPlatform } from './platform/index.js';
import type { AutostartAction, AutostartControl, AutostartLaunch, ServiceControl } from './platform/types.js';

/** What this system runs to start MCPier by itself. */
export function autostartAction(launch: AutostartLaunch): AutostartAction {
  return getPlatform().autostartAction(launch);
}

/** Reads an action back into the parts the status shows. */
export function describeAutostartAction(
  action: AutostartAction,
): Pick<AutostartStatus, 'command' | 'arguments' | 'paths'> {
  return getPlatform().describeAutostart(action);
}

/** The status; a failure to read it is reported, not thrown. With `service`, also how that is doing. */
export async function readAutostartStatus(
  control: AutostartControl,
  taskName: string = control.defaultName,
  service?: ServiceControl,
): Promise<AutostartStatus> {
  try {
    const action = await control.query(taskName);
    if (!action) return { enabled: false, taskName };
    const status = await service?.status(taskName);
    return {
      enabled: true,
      taskName,
      ...describeAutostartAction(action),
      ...(status
        ? {
            service: {
              state: status.state,
              lingering: status.lingering,
              ...(status.lastFailure ? { lastFailure: status.lastFailure } : {}),
            },
          }
        : {}),
    };
  } catch (error) {
    return {
      enabled: false,
      unknown: true,
      taskName,
      detail: `Could not read the ${SYSTEM_WORDS[getPlatform().system].autostart}: ${(error as Error)?.message ?? String(error)}`,
    };
  }
}

export const AUTOSTART_COMMANDS: AutostartResponse['commands'] = {
  enable: 'mcpier autostart enable',
  disable: 'mcpier autostart disable',
};
