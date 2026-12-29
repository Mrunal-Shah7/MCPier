#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { Command, Option } from 'commander';
import { projectVersion, runGatewayProcess } from '@mcpier/core';
import { authCimdDocument, authLogin, authLogout, authRefresh, authStatus } from './commands/auth.js';
import { secretDelete, secretList, secretSet } from './commands/secret.js';
import {
  serverAction,
  serverAdd,
  serverImport,
  serverList,
  serverLogs,
  serverRemove,
  serverShow,
  type ServerAddOptions,
  type ServerImportOptions,
} from './commands/server.js';
import { applyStartOverrides, startCommand } from './commands/start.js';
import { autostartDisable, autostartEnable, autostartStatus } from './commands/autostart.js';
import { doctorCommand } from './commands/doctor.js';
import { stdioCommand } from './commands/stdio.js';
import { toolsCall, toolsList, toolsSearch, toolsToggle } from './commands/tools.js';
import { connectCommand } from './commands/connect.js';
import { registryAdd, registrySearch, registryShow, serverUpdate } from './commands/registry.js';
import { backupCommand, restoreCommand } from './commands/backup.js';
import {
  accountAdd,
  accountAuth,
  accountDefault,
  accountList,
  accountRemove,
  profileAccounts,
  type AccountAddOptions,
} from './commands/account.js';
import {
  applyCommand,
  clientsHistory,
  clientsList,
  clientsRestore,
  clientsUndo,
  importClientCommand,
} from './commands/clients.js';
import { profileAdd, profileList, profileRemove, profileServer, profileShow } from './commands/profile.js';
import { openCommand } from './commands/open.js';
import { finishUpdate, updateCommand } from './commands/update.js';
import { sessionsList, sessionsRevoke } from './commands/sessions.js';
import { callsExport, type CallsExportOptions } from './commands/calls.js';
import { changesList, changesSeen, changesShow } from './commands/changes.js';
import { execCommand } from './commands/exec.js';
import { settingsSet, settingsShow } from './commands/settings.js';
import { skillsList, skillsShow, skillsSwitch } from './commands/skills.js';
import {
  skillsAdd,
  skillsCheck,
  skillsRemove,
  skillsSet,
  skillsUpdate,
  type AddSkillOptions,
  type SetSkillOptions,
} from './commands/own-skills.js';
import { statusCommand } from './commands/status.js';
import { stopCommand } from './commands/stop.js';
import { reportError } from './errors.js';
import { SYSTEM_WORDS } from '@mcpier/shared';

/** This script's own path: the background gateway is started by running it again. */
const CLI_ENTRY = fileURLToPath(import.meta.url);

const onWindows = process.platform === 'win32';
const words = SYSTEM_WORDS[onWindows ? 'windows' : 'linux'];

const program = new Command('mcpier')
  .description('MCPier: one local MCP gateway in front of all your MCP servers.')
  .version(projectVersion(), '-v, --version', 'print the MCPier version')
  .option('--debug', 'show full error details')
  .helpOption('-h, --help', 'show help')
  .showHelpAfterError('(run "mcpier --help" for the list of commands)');

/** Runs a command and turns its result (or error) into the process exit code. */
async function run(action: () => Promise<number>): Promise<void> {
  try {
    process.exitCode = await action();
  } catch (error) {
    process.exitCode = reportError(error, Boolean(program.opts<{ debug?: boolean }>().debug));
  }
}

/**
 * Exits once stdout and stderr are flushed. HTTP keep-alive sockets from the health checks
 * would otherwise hold the process open for a few seconds after the command is done.
 */
function exitWhenFlushed(): void {
  const code = Number(process.exitCode ?? 0);
  process.stdout.write('', () => process.stderr.write('', () => process.exit(code)));
}

/** Help text listing example commands (written for Git Bash). */
const examples = (...lines: string[]) =>
  ['', onWindows ? 'Examples (Git Bash):' : 'Examples:', ...lines.map((line) => `  ${line}`)].join('\n');

program
  .command('start')
  .description('start the gateway in the background, and open the dashboard when run in a terminal')
  .option('--foreground', 'run the gateway in this terminal; Ctrl+C stops it')
  .option('--home <dir>', 'the data directory to use (instead of the MCPIER_HOME variable)')
  .option('--port <n>', 'the port to use (instead of the MCPIER_PORT variable)')
  .option('--no-open', 'do not open the dashboard (it opens, signed in, only when run in a terminal)')
  .option('--json', 'print machine-readable JSON (never opens the dashboard)')
  .addHelpText('after', examples('mcpier start', 'mcpier start --no-open', 'mcpier start --foreground'))
  .action((options: { foreground?: boolean; home?: string; port?: string; open?: boolean; json?: boolean }) =>
    run(async () => {
      // Before anything resolves the data directory or the port; the background gateway
      // inherits them. The autostart task uses these (a task cannot set variables).
      applyStartOverrides(options);
      return startCommand({
        foreground: options.foreground,
        cliEntry: CLI_ENTRY,
        open: options.open,
        json: options.json,
      });
    }),
  );

program
  .command('stop')
  .description('stop the running gateway')
  .action(() => run(stopCommand));

program
  .command('status')
  .description('show whether the gateway is running (exit code 3 when stopped)')
  .option('--json', 'print machine-readable JSON')
  .action((options: { json?: boolean }) => run(() => statusCommand({ ...options, cliEntry: CLI_ENTRY })));

// ---- server

const collect = (value: string, previous: string[] = []) => [...previous, value];

const server = program
  .command('server')
  .description('add, change and manage upstream MCP servers')
  .addHelpText(
    'after',
    `
Examples (Git Bash):
  mcpier server list
  mcpier server add files -- npx -y @modelcontextprotocol/server-filesystem "C:\\Users\\me\\mcpier-test"
  mcpier secret set github-token
  mcpier server add github --url <url from the server's README> --header "Authorization: Bearer secret:github-token"
  mcpier server import servers.json`,
  );

server
  .command('list')
  .description('list servers with status, protocol version, tool counts and last error')
  .option('--json', 'print machine-readable JSON')
  .addHelpText('after', examples('mcpier server list', 'mcpier server list --json'))
  .action((options: { json?: boolean }) => run(() => serverList(options)));

server
  .command('add <name> [command...]')
  .description('add a stdio server (command after --) or a remote server (--url)')
  .option('--url <url>', 'remote server URL (Streamable HTTP)')
  .option('--oauth', 'the remote server signs in with OAuth')
  .option(
    '--scope <scope>',
    'OAuth scope to request, repeatable (a value with spaces is split); exactly these are requested. Implies --oauth',
    collect,
  )
  .option('--client-id <id>', "OAuth client ID registered in the provider's console. Implies --oauth")
  .option(
    '--client-secret <secret:name>',
    'its client secret, only as a reference (store it first with: mcpier secret set <name>). Implies --oauth',
  )
  .option(
    '--header <"Name: value">',
    'request header, repeatable; the value may be "Bearer secret:<name>"',
    collect,
  )
  .option('--env <KEY=VALUE>', 'environment variable, repeatable; the value may be secret:<name>', collect)
  .option('--description <text>', 'one-line description')
  .option('--protocol <mode>', 'protocol negotiation: auto (default), legacy or modern')
  .option('--timeout <ms>', 'per-call time limit in milliseconds (default 60000)')
  .option('--startup-timeout <ms>', 'how long starting may take, in milliseconds (default 90000)')
  .option('--disabled', 'add it without starting it')
  .option(
    '--profile <name>',
    'also add it to this profile, repeatable (it is always in the default profile)',
    collect,
  )
  .addHelpText(
    'after',
    `
Examples (Git Bash):
  mcpier server add files -- npx -y @modelcontextprotocol/server-filesystem "C:\\Users\\me\\mcpier-test"
  mcpier server add github --env GITHUB_PERSONAL_ACCESS_TOKEN=secret:github-token -- "C:\\tools\\github-mcp-server.exe" stdio
  mcpier server add github-remote --url <url from the server's README> --header "Authorization: Bearer secret:github-token"
  mcpier server add notion --url <url from the server's README> --oauth
  mcpier secret set linear-client-secret
  mcpier server add linear --url <url> --client-id <id> --client-secret secret:linear-client-secret --scope read --scope write
  mcpier server add notes --profile work -- npx -y <notes server package>

Git Bash turns arguments that start with "/" into paths. For "cmd /c …" commands, run
the command with MSYS_NO_PATHCONV=1 in front, or import the server from a JSON file.`,
  )
  .action((name: string, command: string[], options: ServerAddOptions) =>
    run(() => serverAdd(name, command, options)),
  );

server
  .command('import <file>')
  .description('add servers from an mcpServers JSON block in a file (or "-" for standard input)')
  .option('--dry-run', 'show what would be created without saving anything')
  .option('--move-secrets', `store every credential-looking value in ${words.secrets} without asking`)
  .option('--keep-secrets', 'keep credential-looking values as plain text without asking')
  .addHelpText(
    'after',
    `
Accepts {"mcpServers": {...}}, VS Code's {"servers": {...}}, or a bare map of entries.
In a terminal, MCPier asks for each credential-looking value whether to move it into
${words.secrets}. Without a terminal and without a flag, values stay plain (with a warning).

Examples (Git Bash):
  mcpier server import claude_desktop_config.json --dry-run
  cat servers.json | mcpier server import - --move-secrets`,
  )
  .action((file: string, options: ServerImportOptions) => run(() => serverImport(file, options)));

server
  .command('show <name>')
  .description('show a server: config as stored, status with detail, and tools')
  .option('--json', 'print machine-readable JSON')
  .addHelpText('after', examples('mcpier server show files', 'mcpier server show files --json'))
  .action((name: string, options: { json?: boolean }) => run(() => serverShow(name, options)));

for (const [action, description] of [
  ['enable', 'enable a server (and start it)'],
  ['disable', 'disable a server (and stop it)'],
  ['start', 'start a stopped, failed or crashed server'],
  ['stop', 'stop a server until it is started again (stays enabled)'],
  ['restart', 'restart a server'],
  ['refresh', 'list a server’s tools again'],
] as const) {
  const command = server
    .command(`${action} <name>`)
    .description(description)
    .addHelpText('after', examples(`mcpier server ${action} files`));
  // enable and disable can report the resulting server as JSON.
  if (action === 'enable' || action === 'disable') {
    command.option('--json', 'print the resulting server as JSON');
  }
  command.action((name: string, options: { json?: boolean }) =>
    run(() => serverAction(action, name, options)),
  );
}

server
  .command('update <name>')
  .description('move a server added from the MCP registry to a newer version (previewed; it restarts)')
  .option('--to <version>', 'the version (default: the newest the daily check found)')
  .option(
    '--var <KEY=value>',
    'a value the new version needs, repeatable (a secret as KEY=secret:<name>)',
    collect,
  )
  .option('--yes', 'confirm without a question (needed when not in a terminal)')
  .option('--json', 'print machine-readable JSON')
  .action((name: string, options: { to?: string; var?: string[]; yes?: boolean; json?: boolean }) =>
    run(() => serverUpdate(name, options)),
  );

server
  .command('remove <name>')
  .description('remove a server (stops it and drops its tools)')
  .addHelpText('after', examples('mcpier server remove files'))
  .action((name: string) => run(() => serverRemove(name)));

server
  .command('logs <name>')
  .description("print a server's recent log lines (stderr, protocol logs, connection events)")
  .option('--lines <n>', 'how many lines (default 50)')
  .option('--follow', 'keep printing new lines until Ctrl+C')
  .addHelpText('after', examples('mcpier server logs files --lines 20', 'mcpier server logs files --follow'))
  .action((name: string, options: { lines?: string; follow?: boolean }) =>
    run(() => serverLogs(name, options)),
  );

// ---- profile

const account = server
  .command('account')
  .description('a server\'s other accounts: its own credentials are the "default" account')
  .addHelpText(
    'after',
    `
Each account sets its own values for some env variables (stdio) or headers (http). A remote
server's account signs in with headers or with OAuth, on its own. Clients choose one with
"account" in call_tool.
${examples(
  'mcpier server account list github',
  'mcpier secret set github-work-token',
  'mcpier server account add github work --label "Work" --header "Authorization=Bearer secret:github-work-token"',
  'mcpier server account add notion work && mcpier auth login notion --account work',
  'mcpier server account add api work --oauth --client-id my-client && mcpier auth login api --account work',
  'mcpier server account auth api work --headers',
  'mcpier server account default github work',
)}`,
  );

account
  .command('list <server>')
  .description("a server's accounts, which is the default, and whether each is connected")
  .option('--json', 'print machine-readable JSON')
  .action((serverName: string, options: { json?: boolean }) => run(() => accountList(serverName, options)));

account
  .command('add <server> <account>')
  .description('add an account; it connects the first time a call uses it')
  .option('--label <text>', 'a name to show for it')
  .option('--env <KEY=value>', 'its own value for an env variable (stdio), repeatable', collect)
  .option('--header <KEY=value>', 'its own value for a header (http), repeatable', collect)
  .option('--oauth', 'it signs in with OAuth (http), whatever the server uses')
  .option('--headers', 'it signs in with its headers (http), whatever the server uses')
  .option('--client-id <id>', 'with --oauth: its own OAuth client ID')
  .option('--client-secret <secret:name>', 'with --client-id: its client secret, as a secret reference')
  .option('--scope <scope>', 'with --oauth: a scope it asks for, repeatable', collect)
  .option('--json', 'print machine-readable JSON')
  .action((serverName: string, accountName: string, options: AccountAddOptions) =>
    run(() => accountAdd(serverName, accountName, options)),
  );

account
  .command('auth <server> <account>')
  .description('how an account signs in: --oauth or --headers ("default" changes the server\'s own)')
  .option('--oauth', 'sign in with OAuth')
  .option('--headers', 'sign in with headers (signs it out of OAuth)')
  .action((serverName: string, accountName: string, options: { oauth?: boolean; headers?: boolean }) =>
    run(() => accountAuth(serverName, accountName, options)),
  );

account
  .command('remove <server> <account>')
  .description('remove an account (and its sign-in)')
  .action((serverName: string, accountName: string) => run(() => accountRemove(serverName, accountName)));

account
  .command('default <server> <account>')
  .description('the account calls use when they name none ("default" for the server\'s own)')
  .action((serverName: string, accountName: string) => run(() => accountDefault(serverName, accountName)));

const profile = program
  .command('profile')
  .description('named lists of servers: a client on a profile sees only its servers')
  .addHelpText(
    'after',
    `
A client connected to http://127.0.0.1:<port>/mcp/p/<name> sees only that profile's servers
and tools. /mcp is the built-in "default" profile: every enabled server.
${examples(
  'mcpier profile list',
  'mcpier profile add work --server github --server files --description "Day job"',
  'mcpier profile add-server work notes',
  'mcpier connect claude-desktop --profile work',
)}`,
  );

profile
  .command('list')
  .description('list profiles (the built-in default first) with their servers, tools and endpoint')
  .option('--json', 'print machine-readable JSON')
  .addHelpText('after', examples('mcpier profile list', 'mcpier profile list --json'))
  .action((options: { json?: boolean }) => run(() => profileList(options)));

profile
  .command('show <name>')
  .description('show one profile: servers, enabled tools, endpoint and last call ("default" too)')
  .option('--json', 'print machine-readable JSON')
  .addHelpText('after', examples('mcpier profile show work', 'mcpier profile show default --json'))
  .action((name: string, options: { json?: boolean }) => run(() => profileShow(name, options)));

profile
  .command('add <name>')
  .description('create a profile (its name is part of its URL and cannot change later)')
  .option('--server <name>', 'a server in the profile, repeatable', collect)
  .option('--description <text>', 'one-line description')
  .option('--json', 'print the new profile as JSON')
  .addHelpText(
    'after',
    examples('mcpier profile add work --server github --server files', 'mcpier profile add empty'),
  )
  .action((name: string, options: { server?: string[]; description?: string; json?: boolean }) =>
    run(() => profileAdd(name, options)),
  );

profile
  .command('remove <name>')
  .description(
    "delete a profile; clients configured with its URL stop working (they get a 'no profile' error)",
  )
  .option('--json', 'print the result as JSON')
  .addHelpText('after', examples('mcpier profile remove work'))
  .action((name: string, options: { json?: boolean }) => run(() => profileRemove(name, options)));

profile
  .command('add-server <profile> <server>')
  .description('add a server to a profile')
  .option('--json', 'print the profile as JSON')
  .addHelpText('after', examples('mcpier profile add-server work notes'))
  .action((name: string, serverName: string, options: { json?: boolean }) =>
    run(() => profileServer('add', name, serverName, options)),
  );

profile
  .command('accounts <profile> <server>')
  .description("which of a server's accounts this profile's clients use by default, and may use")
  .option('--default <account>', 'the account calls through this profile use when they name none')
  .option('--only <account>', 'allow only this account through this profile, repeatable', collect)
  .option('--clear', "drop the profile's rule for this server")
  .addHelpText(
    'after',
    examples(
      'mcpier profile accounts work github --default work --only work',
      'mcpier profile accounts work github --clear',
    ),
  )
  .action(
    (name: string, serverName: string, options: { default?: string; only?: string[]; clear?: boolean }) =>
      run(() => profileAccounts(name, serverName, options)),
  );

profile
  .command('remove-server <profile> <server>')
  .description('take a server out of a profile (the server itself stays)')
  .option('--json', 'print the profile as JSON')
  .addHelpText('after', examples('mcpier profile remove-server work notes'))
  .action((name: string, serverName: string, options: { json?: boolean }) =>
    run(() => profileServer('remove', name, serverName, options)),
  );

// ---- tools

const tools = program
  .command('tools')
  .description('list, toggle and call tools')
  .addHelpText(
    'after',
    examples(
      'mcpier tools list --server files',
      'mcpier tools disable files__write_file',
      `mcpier tools call files__read_file --args '{"path":"C:\\\\Users\\\\me\\\\notes.txt"}'`,
    ),
  );

tools
  .command('list')
  .description('list enabled, available tools (by full name server__tool)')
  .option('--server <name>', 'only this server')
  .option('--all', 'include disabled and unavailable tools, marked')
  .option('--json', 'print machine-readable JSON')
  .addHelpText(
    'after',
    examples('mcpier tools list', 'mcpier tools list --server files --all', 'mcpier tools list --json'),
  )
  .action((options: { server?: string; all?: boolean; json?: boolean }) => run(() => toolsList(options)));

tools
  .command('enable <full-name>')
  .description('enable one tool')
  .addHelpText('after', examples('mcpier tools enable files__write_file'))
  .action((fullName: string) => run(() => toolsToggle(fullName, true)));

tools
  .command('disable <full-name>')
  .description('disable one tool (it stays listed with --all)')
  .addHelpText('after', examples('mcpier tools disable files__write_file'))
  .action((fullName: string) => run(() => toolsToggle(fullName, false)));

tools
  .command('search <query>')
  .description('search tools by what they do (the same search clients get through MCPier)')
  .option('--limit <n>', 'how many matches (1-20, default 5)')
  .option('--server <name>', 'only this server')
  .option('--json', 'print machine-readable JSON')
  .addHelpText(
    'after',
    examples(
      'mcpier tools search "list directory"',
      'mcpier tools search issue --server github --limit 10',
      'mcpier tools search "read file" --json',
    ),
  )
  .action((query: string, options: { limit?: string; server?: string; json?: boolean }) =>
    run(() => toolsSearch(query, options)),
  );

tools
  .command('call <full-name>')
  .description('call a tool and print its result')
  .option('--args <json>', 'arguments as a JSON object')
  .option('--account <name>', "call with one of the server's accounts (default: its own)")
  .option('--json', 'print the raw result')
  .addHelpText(
    'after',
    `
Examples (Git Bash):
  mcpier tools call files__list_directory --args '{"path":"C:\\\\Users\\\\me\\\\mcpier-test"}'
  mcpier tools call github__get_me --json`,
  )
  .action((fullName: string, options: { args?: string; json?: boolean; account?: string }) =>
    run(() => toolsCall(fullName, options)),
  );

// ---- secret

const secret = program
  .command('secret')
  .description(`manage secrets in ${words.secretsInFull}`)
  .addHelpText(
    'after',
    examples('mcpier secret set github-token', 'mcpier secret list', 'mcpier secret delete github-token'),
  );

secret
  .command('set <name>')
  .description('store a secret; the value is read from a hidden prompt, or from standard input when piped')
  .addHelpText(
    'after',
    `
The value is never taken from the command line (it would end up in shell history).

Examples (Git Bash):
  mcpier secret set github-token
  printf '%s' "$TOKEN" | mcpier secret set github-token
Reference it in config as secret:github-token (or "Bearer secret:github-token" in a header).`,
  )
  .action((name: string) => run(() => secretSet(name)));

secret
  .command('list')
  .description('list secret names, their last four characters, and which servers use them')
  .option('--json', 'print machine-readable JSON')
  .addHelpText('after', examples('mcpier secret list', 'mcpier secret list --json'))
  .action((options: { json?: boolean }) => run(() => secretList(options)));

secret
  .command('delete <name>')
  .description('delete a secret; refused while a server uses it, unless --force')
  .option('--force', 'delete even if servers use it')
  .addHelpText(
    'after',
    examples('mcpier secret delete github-token', 'mcpier secret delete github-token --force'),
  )
  .action((name: string, options: { force?: boolean }) => run(() => secretDelete(name, options)));

// ---- auth

const auth = program
  .command('auth')
  .description('sign in to OAuth servers, check, refresh and sign out')
  .addHelpText(
    'after',
    examples(
      'mcpier auth login notion',
      'mcpier auth status',
      'mcpier auth refresh notion',
      'mcpier auth logout notion',
      'mcpier auth cimd-document > client.json',
    ),
  );

auth
  .command('login <server>')
  .description('sign in to an OAuth server in your browser, then wait until it is done')
  .option('--print-url', 'print the sign-in link instead of opening a browser')
  .option('--account <name>', "sign in one of the server's accounts (default: its own)")
  .addHelpText(
    'after',
    examples(
      'mcpier auth login notion',
      'mcpier auth login notion --print-url',
      'mcpier auth login notion --account work',
    ),
  )
  .action((server: string, options: { printUrl?: boolean; account?: string }) =>
    run(() => authLogin(server, options)),
  );

auth
  .command('status [server]')
  .description('show the sign-in of one OAuth server, or a table of all of them')
  .option('--account <name>', "one of the server's accounts (default: its own)")
  .option('--json', 'print machine-readable JSON')
  .addHelpText('after', examples('mcpier auth status', 'mcpier auth status notion --json'))
  .action((server: string | undefined, options: { json?: boolean; account?: string }) =>
    run(() => authStatus(server, options)),
  );

auth
  .command('refresh <server>')
  .description("refresh a server's access token now")
  .option('--account <name>', "one of the server's accounts (default: its own)")
  .action((server: string, options: { account?: string }) => run(() => authRefresh(server, options)));

auth
  .command('logout <server>')
  .description('sign out (revokes the refresh token when the server allows it)')
  .option('--forget-client', 'also forget the registration, so the next sign-in registers again')
  .option('--account <name>', "sign out one of the server's accounts (default: its own)")
  .addHelpText('after', examples('mcpier auth logout notion', 'mcpier auth logout notion --forget-client'))
  .action((server: string, options: { forgetClient?: boolean; account?: string }) =>
    run(() => authLogout(server, options)),
  );

auth
  .command('cimd-document')
  .description('print the client ID metadata document to publish at the "cimdUrl" setting')
  .action(() => run(authCimdDocument));

// ---- autostart

const autostart = program
  .command('autostart')
  .description(
    onWindows
      ? 'start MCPier hidden when you sign in to Windows (a logon task)'
      : 'run MCPier as a service that starts with this machine (systemd)',
  )
  .addHelpText(
    'after',
    examples('mcpier autostart enable', 'mcpier autostart status', 'mcpier autostart disable'),
  );

autostart
  .command('enable')
  .description(`create (or replace) the ${words.autostart} with this ${words.node} and this MCPier`)
  .action(() => run(() => autostartEnable({ cliEntry: CLI_ENTRY })));

autostart
  .command('disable')
  .description(`remove the ${words.autostart}`)
  .action(() => run(() => autostartDisable()));

autostart
  .command('status')
  .description(`show whether the ${words.autostart} exists and what it runs`)
  .option('--json', 'print machine-readable JSON')
  .action((options: { json?: boolean }) => run(() => autostartStatus(options)));

// ---- doctor

program
  .command('doctor')
  .description('check everything that commonly goes wrong, and say how to fix it (exit 1 on a failure)')
  .option('--json', 'print the results as JSON')
  .addHelpText(
    'after',
    `
Checks the environment (Node.js, the commands servers use), the data directory, the gateway,
${words.secrets} and OAuth sign-ins, every server, and the MCP clients set up on this
machine. Client config files are only read, never changed.${examples('mcpier doctor', 'mcpier doctor --json')}`,
  )
  .action((options: { json?: boolean }) => run(() => doctorCommand({ ...options, cliEntry: CLI_ENTRY })));

// ---- update

program
  .command('update')
  .description('install the newest MCPier with npm and restart it, after a question')
  .option('--check', 'only look whether there is a newer version')
  .option('--yes', 'confirm without a question (needed when not in a terminal)')
  .addHelpText('after', examples('mcpier update --check', 'mcpier update'))
  .action((options: { check?: boolean; yes?: boolean }) => run(() => updateCommand(options)));

// ---- open

program
  .command('open')
  .description('sign in and open the dashboard in your browser (starts the gateway if needed)')
  .option('--print-url', 'print the one-time sign-in link instead of opening a browser')
  .addHelpText('after', examples('mcpier open', 'mcpier open --print-url'))
  .action((options: { printUrl?: boolean }) => run(() => openCommand({ ...options, cliEntry: CLI_ENTRY })));

// ---- exec (code mode)

program
  .command('exec [file]')
  .description(
    'run a script (JavaScript or TypeScript) through MCPier, as execute does; - or no file reads standard input',
  )
  .option('--profile <name>', "run as a client on this profile would: only its servers' tools")
  .option('--json', 'print the whole result as JSON')
  .addHelpText(
    'after',
    `
The script is the body of an async function (await works; return gives the result), or one
async () => { … } function. Inside: tools.server__tool(args), mcp.call, mcp.search,
mcp.listServers and console.log. Exits 1 when the script fails.${examples(
      'mcpier exec report.ts',
      'mcpier exec report.ts --profile work --json',
      "echo 'return await mcp.listServers();' | mcpier exec",
    )}`,
  )
  .action((file: string | undefined, options: { profile?: string; json?: boolean }) =>
    run(() => execCommand(file, options)),
  );

// ---- settings

const settings = program
  .command('settings')
  .description('show the settings, or change one with: mcpier settings set <key> <value>')
  .option('--json', 'print machine-readable JSON')
  .addHelpText(
    'after',
    examples(
      'mcpier settings',
      'mcpier settings set codeMode.exposure classic',
      'mcpier settings set codeMode.maxToolCalls 50',
      'mcpier settings set resultSizeLimitKb 200',
    ),
  )
  .action((options: { json?: boolean }) => run(() => settingsShow(options)));

settings
  .command('set <key> <value>')
  .description('change one setting (a dotted key goes one level down, such as codeMode.exposure)')
  .option('--json', 'print the saved settings as JSON')
  .addHelpText(
    'after',
    examples(
      'mcpier settings set metaDescriptions.search_tools "Finds tools. Give a few words about the task."',
      'mcpier settings set metaDescriptions.search_tools null',
    ),
  )
  // `settings` has --json too, and takes it: ask for both.
  .action((key: string, value: string, _options: { json?: boolean }, command: Command) =>
    run(() => settingsSet(key, value, command.optsWithGlobals())),
  );

// ---- changes

const changesCommand = program
  .command('changes')
  .description("what changed in your servers' tools, skills and instructions since you last looked")
  .addHelpText(
    'after',
    `
A changed tool or skill keeps working: this list only tells you. To turn one off:
  mcpier tools disable <server__tool>, or mcpier skills disable <server>:<skill>
${examples('mcpier changes list', 'mcpier changes show github', 'mcpier changes seen github')}`,
  );

changesCommand
  .command('list')
  .description('the servers that changed something, with how much')
  .option('--json', 'print machine-readable JSON')
  .action((options: { json?: boolean }) => run(() => changesList(options)));

changesCommand
  .command('show <server>')
  .description('each change of a server, old and new')
  .option('--json', 'print machine-readable JSON')
  .action((server: string, options: { json?: boolean }) => run(() => changesShow(server, options)));

changesCommand
  .command('seen <server>')
  .description("mark a server's changes as seen, which empties its list")
  .option('--json', 'print what was marked as JSON')
  .action((server: string, options: { json?: boolean }) => run(() => changesSeen(server, options)));

// ---- calls

program
  .command('calls')
  .description('the call log')
  .command('export [file]')
  .description('save the call log to a file, newest first (- writes to standard output)')
  .option('--format <format>', "json or csv (default: by the file's name, else json)")
  .option('--searches', 'the searches instead of the calls')
  .option('--bodies', 'with the stored arguments and results, which can hold private data')
  .option('--since <time>', 'from this time on, or how far back: 30m, 24h, 7d')
  .option('--until <time>', 'up to this time')
  .option('--server <name>', "only this server's calls")
  .option('--client <name>', 'only what this client did')
  .option('--tool <text>', 'only tools whose full name holds this')
  .option('--outcome <outcome>', 'only this outcome, such as ok or tool_error')
  .option('--profile <name>', 'only through this profile')
  .option('--force', 'replace the file if it exists')
  .addHelpText(
    'after',
    examples(
      'mcpier calls export',
      'mcpier calls export week.csv --since 7d',
      'mcpier calls export errors.json --outcome tool_error --bodies',
    ),
  )
  .action((file: string | undefined, options: CallsExportOptions) => run(() => callsExport(file, options)));

// ---- skills

const skillsCommand = program
  .command('skills')
  .description('the skills your servers publish and your own, and which of them clients get')
  .addHelpText(
    'after',
    `
A skill tells an agent how to do something. To switch all of a server's off, with its
instructions, name the server alone. Your own have an id that begins with @own: add them from a file, a
folder or GitHub. MCPier shows each one before it saves it.
${examples(
  'mcpier skills list',
  'mcpier skills show github:issue-triage',
  'mcpier skills disable github:issue-triage',
  'mcpier skills disable github',
  'mcpier skills add ./release-notes',
  'mcpier skills add https://github.com/owner/repository/tree/main/skills/release-notes --profile work',
)}`,
  );

skillsCommand
  .command('list')
  .description('each skill: its state, its files and what it is for')
  .option('--server <name>', 'only the skills of this server')
  .option('--json', 'print machine-readable JSON')
  .action((options: { server?: string; json?: boolean }) => run(() => skillsList(options)));

skillsCommand
  .command('show <skill>')
  .description("a skill's text, or one of its other files (<server>:<skill>)")
  .option('--file <path>', 'the file to show (default: SKILL.md)')
  .option('--json', 'print machine-readable JSON')
  .action((skill: string, options: { file?: string; json?: boolean }) =>
    run(() => skillsShow(skill, options)),
  );

for (const [verb, on] of [
  ['enable', true],
  ['disable', false],
] as const)
  skillsCommand
    .command(`${verb} <target>`)
    .description(
      `switch a skill (<server>:<skill>), or everything of a server (<server>), ${on ? 'on' : 'off'}`,
    )
    .option('--json', "print the server's skills as JSON")
    .action((target: string, options: { json?: boolean }) => run(() => skillsSwitch(target, on, options)));

for (const [verb, argument, description, action] of [
  [
    'add',
    '<from>',
    'add a skill of your own: a SKILL.md, a folder with one, or an address on GitHub',
    skillsAdd,
  ],
  ['update', '<skill>', 'take the newest version of a skill of yours that came from GitHub', skillsUpdate],
] as const) {
  const command = skillsCommand.command(`${verb} ${argument}`).description(description);
  if (verb === 'add')
    command
      .option('--server <name>', 'it belongs to this server: clients that have the server have it')
      .option('--profile <name>', 'only this profile has it, repeatable (default: every profile)', collect);
  command
    .option('--accept-findings', 'save it although the firewall finds something in it')
    .option('--dry-run', 'show it without saving anything')
    .option('--yes', 'save it without a question (needed when not in a terminal)')
    .option('--json', 'print machine-readable JSON')
    .action((from: string, options: AddSkillOptions) => run(() => action(from, options)));
}

skillsCommand
  .command('check')
  .description('look on GitHub for newer versions of your skills')
  .option('--json', 'print machine-readable JSON')
  .action((options: { json?: boolean }) => run(() => skillsCheck(options)));

skillsCommand
  .command('set <skill>')
  .description('change which server or profiles a skill of yours belongs to')
  .option('--server <name>', 'it belongs to this server')
  .option('--no-server', 'it belongs to no server')
  .option('--profile <name>', 'only this profile has it, repeatable', collect)
  .option('--all-profiles', 'every profile has it')
  .option('--json', 'print the skill as JSON')
  .action((skill: string, options: SetSkillOptions, command: Command) =>
    // Commander fills in `server: true` for an option that has a `--no-` form.
    run(() =>
      skillsSet(
        skill,
        command.getOptionValueSource('server') === 'cli' ? options : { ...options, server: undefined },
      ),
    ),
  );

skillsCommand
  .command('remove <skill>')
  .description('remove a skill of yours, with its files')
  .option('--yes', 'confirm without a question (needed when not in a terminal)')
  .option('--json', 'print what was removed as JSON')
  .action((skill: string, options: { yes?: boolean; json?: boolean }) =>
    run(() => skillsRemove(skill, options)),
  );

// ---- sessions

const sessions = program
  .command('sessions')
  .description('the browsers signed in to the dashboard, and signing them out')
  .addHelpText(
    'after',
    examples('mcpier sessions list', 'mcpier sessions revoke <id>', 'mcpier sessions revoke --all'),
  );

sessions
  .command('list')
  .description('list signed-in browsers: id, browser, host, signed in, last used, expires')
  .option('--json', 'print machine-readable JSON')
  .action((options: { json?: boolean }) => run(() => sessionsList(options)));

sessions
  .command('revoke [id]')
  .description('sign one browser out (by its id), or every browser with --all')
  .option('--all', 'sign out every browser')
  .option('--json', 'print the ids signed out as JSON')
  .action((id: string | undefined, options: { all?: boolean; json?: boolean }) =>
    run(() => sessionsRevoke(id, options)),
  );

// ---- clients: Apply to client, Import, history, Undo, Restore (Sprint 10)

const clientsCommand = program
  .command('clients')
  .description("each client MCPier can set up: found or not, its config file, and MCPier's entries in it")
  .option('--json', 'print machine-readable JSON')
  .addHelpText(
    'after',
    examples(
      'mcpier clients',
      'mcpier clients history cursor',
      'mcpier clients undo <change-id>',
      'mcpier clients restore cursor <backup>',
    ),
  )
  .action((options: { json?: boolean }) => run(() => clientsList(options)));

clientsCommand
  .command('history [client]')
  .description("the changes MCPier made to client configs (newest first), and a client's backups")
  .option('--json', 'print machine-readable JSON')
  // `--json` may be read by `clients` itself (its own option), so both are merged.
  .action((client: string | undefined, options: { json?: boolean }, command: Command) =>
    run(() => clientsHistory(client, { ...command.optsWithGlobals(), ...options })),
  );

clientsCommand
  .command('undo <change-id>')
  .description('reverse one change on the file as it is now (entries added since are kept)')
  .option('--dry-run', 'show the preview without writing anything')
  .option('--yes', 'confirm without a question (needed when not in a terminal)')
  .option('--json', 'print machine-readable JSON')
  .action(
    (changeId: string, options: { dryRun?: boolean; yes?: boolean; json?: boolean }, command: Command) =>
      run(() => clientsUndo(changeId, { ...command.optsWithGlobals(), ...options })),
  );

clientsCommand
  .command('restore <client> <backup>')
  .description("replace a client's whole config file with one of its backups")
  .option('--dry-run', 'show the preview without writing anything')
  .option('--yes', 'confirm without a question (needed when not in a terminal)')
  .option('--json', 'print machine-readable JSON')
  .action(
    (
      client: string,
      backup: string,
      options: { dryRun?: boolean; yes?: boolean; json?: boolean },
      command: Command,
    ) => run(() => clientsRestore(client, backup, { ...command.optsWithGlobals(), ...options })),
  );

program
  .command('apply <client>')
  .description("add or update MCPier's entries in a client's config (previewed and backed up first)")
  .option('--profile <name>', 'an entry for this profile, repeatable (default: the default profile)', collect)
  .option('--entry <name>', 'also update this recognised entry under another name, repeatable', collect)
  .option('--dry-run', 'show the preview without writing anything')
  .option('--yes', 'confirm without a question (needed when not in a terminal)')
  .option('--json', 'print machine-readable JSON')
  .addHelpText(
    'after',
    examples(
      'mcpier apply claude-desktop',
      'mcpier apply vscode --profile work --dry-run',
      'mcpier apply cursor --yes',
    ),
  )
  .action(
    (
      client: string,
      options: { profile?: string[]; entry?: string[]; dryRun?: boolean; yes?: boolean; json?: boolean },
    ) => run(() => applyCommand(client, options)),
  );

program
  .command('import-client <client>')
  .description(
    `bring a client's servers into MCPier (secrets into ${words.secrets}); the client keeps them unless --remove`,
  )
  .option('--server <name>', 'import only this server, repeatable (default: all)', collect)
  .option('--remove <name>', 'remove this server from the client after importing it, repeatable', collect)
  .option('--remove-all', 'remove every imported server from the client')
  .option(
    '--profile <name>',
    'the imported servers join this profile, and the client gets its entry; repeatable',
    collect,
  )
  .option('--dry-run', 'show the preview without writing anything')
  .option('--yes', 'confirm without a question (needed when not in a terminal)')
  .option('--json', 'print machine-readable JSON')
  .addHelpText(
    'after',
    examples(
      'mcpier import-client cursor --dry-run',
      'mcpier import-client claude-desktop --remove github --yes',
    ),
  )
  .action(
    (
      client: string,
      options: {
        server?: string[];
        remove?: string[];
        removeAll?: boolean;
        profile?: string[];
        dryRun?: boolean;
        yes?: boolean;
        json?: boolean;
      },
    ) => run(() => importClientCommand(client, options)),
  );

// ---- the MCP registry (Sprint 10)

const registry = program
  .command('registry')
  .description('browse the official MCP registry and add a server from it (pinned to its version)')
  .addHelpText(
    'after',
    examples(
      'mcpier registry search github',
      'mcpier registry show io.github.owner/server',
      'mcpier registry add io.github.owner/server --var API_KEY=secret:my-key',
    ),
  );

registry
  .command('search <query>')
  .description('search registry names (at least 3 characters); results MCPier cannot run are counted')
  .option('--cursor <cursor>', 'the next page (printed after a full page)')
  .option('--hidden', 'also list the results MCPier cannot run, with the reason')
  .option('--json', 'print machine-readable JSON')
  .action((query: string, options: { cursor?: string; hidden?: boolean; json?: boolean }) =>
    run(() => registrySearch(query, options)),
  );

registry
  .command('show <name>')
  .description('every way to run a server, its variables, links and versions')
  .option('--version <v>', 'a version other than the latest')
  .addOption(new Option('--registry-version <v>').hideHelp())
  .option('--json', 'print machine-readable JSON')
  .action((name: string, options: { version?: string; registryVersion?: string; json?: boolean }) =>
    run(() => registryShow(name, { ...options, version: options.registryVersion ?? options.version })),
  );

registry
  .command('add <name>')
  .description('add a registry server, pinned to its version, through the usual server checks')
  .option('--version <v>', 'a version other than the latest')
  .addOption(new Option('--registry-version <v>').hideHelp())
  .option('--option <kind>', 'how to run it: remote, npm or pypi (default: remote, then npm, then pypi)')
  .option('--as <server-name>', 'the server name in MCPier (default: from the registry name)')
  .option('--var <KEY=value>', 'a variable, repeatable; a secret only as KEY=secret:<name>', collect)
  .option('--profile <name>', 'also add it to this profile, repeatable', collect)
  .option('--yes', 'confirm without a question (needed when not in a terminal)')
  .option('--json', 'print machine-readable JSON')
  .action(
    (
      name: string,
      options: {
        version?: string;
        registryVersion?: string;
        option?: string;
        as?: string;
        var?: string[];
        profile?: string[];
        yes?: boolean;
        json?: boolean;
      },
    ) => run(() => registryAdd(name, { ...options, version: options.registryVersion ?? options.version })),
  );

// ---- backup and restore

program
  .command('backup [file]')
  .description(
    'save servers, their profiles and their secrets (encrypted with a passphrase) to a file for another computer',
  )
  .option('--server <name>', 'back up only this server, repeatable (default: all)', collect)
  .option('--settings', 'also save the settings (the port is never restored)')
  .option('--skills', 'with --server: also save your skills that belong to no server')
  .option('--no-secrets', 'name the secrets without their values; then no passphrase is needed')
  .option('--force', 'replace the file if it exists')
  .option('--json', 'print machine-readable JSON')
  .addHelpText(
    'after',
    examples(
      'mcpier backup',
      'mcpier backup ~/Documents/mcpier-work.json --server github --server files --settings',
      'mcpier backup shared.json --no-secrets',
    ) + '\nThe passphrase is asked without echoing, or read from standard input when piped.',
  )
  .action(
    (
      file: string | undefined,
      options: {
        server?: string[];
        settings?: boolean;
        skills?: boolean;
        secrets?: boolean;
        force?: boolean;
        json?: boolean;
      },
    ) => run(() => backupCommand(file, options)),
  );

program
  .command('restore <file>')
  .description('restore a backup: shows what clashes with servers here, then asks before changing anything')
  .option('--on-conflict <choice>', 'for servers already here: skip (default), replace or keep-both')
  .option('--replace <name>', "replace the server here with the backup's, repeatable", collect)
  .option('--keep-both <name>', 'restore it under a new name next to the one here, repeatable', collect)
  .option('--skip <name>', 'do not restore this server, repeatable', collect)
  .option(
    '--overwrite-secret <name>',
    "overwrite this secret here with the backup's value, repeatable",
    collect,
  )
  .option('--overwrite-secrets', "overwrite every secret already here with the backup's value")
  .option('--replace-skill <name>', "replace this skill of yours here with the backup's, repeatable", collect)
  .option('--settings', "restore the backup's settings (all but the port)")
  .option('--dry-run', 'show the preview without changing anything')
  .option('--yes', 'confirm without a question (needed when not in a terminal)')
  .option('--json', 'print machine-readable JSON')
  .addHelpText(
    'after',
    examples(
      'mcpier restore mcpier-backup-2026-12-10.json --dry-run',
      'mcpier restore backup.json --keep-both github --overwrite-secret gh-token',
    ),
  )
  .action(
    (
      file: string,
      options: {
        onConflict?: string;
        replace?: string[];
        keepBoth?: string[];
        skip?: string[];
        overwriteSecret?: string[];
        overwriteSecrets?: boolean;
        replaceSkill?: string[];
        settings?: boolean;
        dryRun?: boolean;
        yes?: boolean;
        json?: boolean;
      },
    ) => run(() => restoreCommand(file, options)),
  );

// ---- connect

program
  .command('connect [client]')
  .description('print the setup snippet for an MCP client (MCPier never edits client config files)')
  .option('--json', 'print the snippets as JSON')
  .option('--profile <name>', "connect to this profile's endpoint: the client sees only its servers")
  .addHelpText(
    'after',
    examples(
      'mcpier connect',
      'mcpier connect claude-desktop',
      'mcpier connect vscode --json',
      'mcpier connect cursor --profile work',
    ),
  )
  .action((client: string | undefined, options: { json?: boolean; profile?: string }) =>
    run(() => connectCommand(client, { ...options, cliEntry: CLI_ENTRY })),
  );

// ---- stdio bridge

program
  .command('stdio')
  .alias('bridge')
  .description(
    'relay MCP over stdin/stdout to the gateway, starting it if needed (for clients that launch a command)',
  )
  .option('--profile <name>', "relay to this profile's endpoint (exit code 2 when there is no such profile)")
  .option('--home <dir>', 'the data directory of the gateway to reach (instead of the MCPIER_HOME variable)')
  .option('--port <n>', 'the port of the gateway to reach (instead of the MCPIER_PORT variable)')
  .addHelpText(
    'after',
    `
Clients start this command themselves; you do not run it by hand. Use "mcpier connect" to get
the snippet for your client. Standard output carries MCP messages only; messages for people
go to standard error. "mcpier bridge" is the same command.`,
  )
  .action((options: { profile?: string; home?: string; port?: string }) =>
    run(() => {
      // A gateway started with MCPIER_HOME or MCPIER_PORT: its snippet passes them (TR-009).
      applyStartOverrides(options);
      return stdioCommand({ cliEntry: CLI_ENTRY, ...(options.profile ? { profile: options.profile } : {}) });
    }),
  );

// Internal: the background process `mcpier start` launches. Not shown in help.
program
  .command('run-gateway', { hidden: true })
  .action(() => run(() => runGatewayProcess({ foreground: false, cliEntry: CLI_ENTRY })));

// Internal: a new version's part of an update, started by the gateway of the old one. Its name and options
// are what an older MCPier calls: they may not change.
program
  .command('finish-update', { hidden: true })
  .requiredOption('--from <version>')
  .requiredOption('--to <version>')
  .action((options: { from: string; to: string }) =>
    run(() => finishUpdate({ ...options, cliEntry: CLI_ENTRY })),
  );

if (process.argv.length <= 2) program.help();
// After `mcpier registry …`, `--version <v>` names a registry version, not MCPier's own: the
// program's version flag is recognised anywhere and would take it, so it is renamed first.
const argv =
  process.argv[2] === 'registry'
    ? process.argv.map((arg, index) =>
        index <= 2
          ? arg
          : arg === '--version'
            ? '--registry-version'
            : arg.replace(/^--version=/, '--registry-version='),
      )
    : process.argv;
await program.parseAsync(argv);
exitWhenFlushed();
