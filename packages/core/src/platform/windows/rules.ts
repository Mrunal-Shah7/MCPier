import type { SystemRules } from '../types.js';
import { autostartAction, describeAutostartAction } from './autostart-action.js';
import { clientFolders, clientLocations, realClientFolders } from './client-folders.js';
import { findAllCommands, findCommand } from './commands.js';
import { buildChildEnv } from './env.js';
import { isInside, samePath } from './paths.js';

export const windowsRules: SystemRules = {
  system: 'windows',
  autostartAction,
  describeAutostart: describeAutostartAction,
  findCommand,
  findAllCommands,
  childEnv: buildChildEnv,
  samePath,
  isInside,
  clientFolders,
  clientLocations,
  realClientFolders,
};
