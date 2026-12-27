/** The system MCPier runs on, and the words that differ between the two. */
export type System = 'windows' | 'linux';

export const SYSTEM_WORDS: Record<
  System,
  {
    /** Where secrets are kept, in a sentence. */
    secrets: string;
    /** The same with its full name, where it is explained. */
    secretsInFull: string;
    /** The most a secret may hold is a limit of this. */
    secretsLimit: string;
    /** What starts MCPier by itself. */
    autostart: string;
    /** The setting's title. */
    autostartTitle: string;
    node: string;
    /** An example of what a server's command can be. */
    program: string;
  }
> = {
  windows: {
    secrets: 'Credential Manager',
    secretsInFull: 'Windows Credential Manager',
    secretsLimit: 'Windows Credential Manager',
    autostart: 'logon task',
    autostartTitle: 'Start with Windows',
    node: 'node.exe',
    program: 'an .exe',
  },
  linux: {
    secrets: 'the secret store',
    secretsInFull: 'the encrypted secret store',
    secretsLimit: 'MCPier',
    autostart: 'service',
    autostartTitle: 'Start with this machine',
    node: 'node',
    program: 'a program',
  },
};
