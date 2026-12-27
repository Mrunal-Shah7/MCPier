/**
 * The program a stdio server names cannot be found. Retrying cannot help until the entry changes
 * (and saving an entry restarts its server), so the server is not restarted on this error.
 */
export class CommandNotFoundError extends Error {
  constructor(readonly command: string) {
    super(commandNotFoundMessage(command));
    this.name = 'CommandNotFoundError';
  }
}

/** What to do about a command that is not found; a whole command line in Command gets its own hint. */
export function commandNotFoundMessage(command: string): string {
  const text = command.trim();
  const first = /^"([^"]+)"/.exec(text)?.[1] ?? text.split(/\s+/)[0] ?? text;
  if (/\s/.test(text) && first !== text && !/\.(?:exe|cmd|bat|com|ps1)$/i.test(text)) {
    return (
      `Command not found: ${text}. It looks like a whole command line: put "${first}" in Command ` +
      `and the rest in Arguments, one per box (Edit server).`
    );
  }
  return `Command not found: ${text}. Check that it is installed and on PATH, or give its full path (Edit server).`;
}

/** The stored secrets cannot be read or changed. The message is meant for the user, whole. */
export class SecretStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecretStoreError';
  }
}

/** systemd cannot run a service for this user. The message says what to do instead. */
export class ServiceUnavailableError extends Error {
  constructor(
    readonly why: 'no-systemd' | 'no-session',
    message: string,
  ) {
    super(message);
    this.name = 'ServiceUnavailableError';
  }
}
