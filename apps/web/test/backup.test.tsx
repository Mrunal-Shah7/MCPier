// Settings → Backup & restore: Back up asks for a passphrase only when a chosen server uses a
// stored secret, sends the chosen servers and saves the file; Restore reads a file, asks for its
// passphrase, previews it with a choice per clashing server and per existing secret, and sends
// those choices.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultConfig, type BackupFile, type BackupPreview } from '@mcpier/shared';
import { fakeApi, renderApp, selectOption, server, status, type FakeCall } from './helpers';

const BACKUP: BackupFile = {
  format: 'mcpier-backup',
  version: 1,
  createdAt: '2026-12-01T10:00:00.000Z',
  mcpierVersion: '2.0.0',
  home: 'C:\\Users\\alice',
  servers: [
    { name: 'github', transport: 'http', url: 'https://api.github.example/mcp' },
    { name: 'files', transport: 'stdio', command: 'node', args: ['C:\\Users\\alice\\files.js'] },
  ],
  profiles: [{ name: 'work', servers: ['github'] }],
  settings: { logRetentionDays: 7 },
  secrets: {
    cipher: 'aes-256-gcm',
    kdf: 'scrypt',
    N: 32768,
    r: 8,
    p: 1,
    salt: 'c2FsdA==',
    iv: 'aXY=',
    tag: 'dGFn',
    data: 'ZGF0YQ==',
    names: ['gh-token'],
  },
};

const PREVIEW: BackupPreview = {
  createdAt: BACKUP.createdAt,
  mcpierVersion: '2.0.0',
  home: { from: 'C:\\Users\\alice', to: 'C:\\Users\\bob' },
  servers: [
    {
      name: 'github',
      transport: 'http',
      summary: 'https://api.github.example/mcp',
      exists: true,
      renameTo: 'github-2',
      paths: [],
      secrets: ['gh-token'],
      oauth: false,
    },
    {
      name: 'files',
      transport: 'stdio',
      summary: 'node C:\\Users\\bob\\files.js',
      exists: false,
      renameTo: 'files',
      paths: [{ field: 'args[0]', from: 'C:\\Users\\alice\\files.js', to: 'C:\\Users\\bob\\files.js' }],
      commandMissing: 'node',
      secrets: [],
      oauth: false,
    },
  ],
  secrets: [{ name: 'gh-token', exists: true, included: true, usedBy: ['github'] }],
  profiles: [{ name: 'work', exists: false, servers: ['github'] }],
  settings: true,
  settingsPaths: [],
};

afterEach(() => vi.unstubAllGlobals());

function routes(posts: FakeCall[]) {
  return {
    'GET /api/status': status(),
    'GET /api/settings': { settings: defaultConfig().settings },
    'GET /api/autostart': {
      status: { enabled: false, taskName: 'MCPier' },
      commands: { enable: '', disable: '' },
    },
    'GET /api/servers': { servers: [server({ name: 'github' }), server({ name: 'files' })] },
    'GET /api/secrets': { secrets: [{ name: 'gh-token', usedBy: ['github'] }], missing: [] },
    'POST /api/backup/export': (call: FakeCall) => {
      posts.push(call);
      return { body: BACKUP };
    },
    'POST /api/backup/preview': (call: FakeCall) => {
      posts.push(call);
      return { body: PREVIEW };
    },
    'POST /api/backup/restore': (call: FakeCall) => {
      posts.push(call);
      return {
        body: {
          added: ['files'],
          replaced: [],
          renamed: [{ from: 'github', to: 'github-2' }],
          skipped: [],
          secretsStored: ['gh-token'],
          secretsKept: [],
          secretsMissing: [],
          profilesCreated: ['work'],
          profilesUpdated: [],
          settings: false,
          signIn: [],
          restarted: [],
        },
      };
    },
  } as Record<string, object>;
}

describe('Settings: Backup & restore', () => {
  it('Back up: a passphrase only for servers with secrets, the chosen servers, a downloaded file', async () => {
    const posts: FakeCall[] = [];
    fakeApi(routes(posts));
    const created = vi.fn(() => 'blob:backup');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }));
    const user = userEvent.setup();
    renderApp('/settings?tab=backups');
    const panel = await screen.findByRole('region', { name: 'Backup and restore' });
    await user.click(within(panel).getByRole('button', { name: 'Back up…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Back up' });
    const save = within(dialog).getByRole('button', { name: 'Save backup' });
    // github uses a stored secret: a passphrase (twice) is needed.
    expect(await within(dialog).findByLabelText('Passphrase')).toBeInTheDocument();
    expect(save).toBeDisabled();
    // Without github, nothing secret goes: no passphrase.
    await user.click(within(dialog).getByRole('checkbox', { name: 'github' }));
    expect(within(dialog).queryByLabelText('Passphrase')).toBeNull();
    await user.click(within(dialog).getByRole('checkbox', { name: 'github' }));
    await user.type(within(dialog).getByLabelText('Passphrase'), 'a long passphrase');
    await user.type(within(dialog).getByLabelText('Passphrase again'), 'a long passphras');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('The two passphrases differ.');
    await user.type(within(dialog).getByLabelText('Passphrase again'), 'e');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Include settings' }));
    await user.click(save);
    await waitFor(() => expect(created).toHaveBeenCalled());
    expect(posts[0]?.body).toEqual({ settings: true, passphrase: 'a long passphrase' });
    expect(await screen.findByText('Backup saved: 2 servers')).toBeInTheDocument();
  });

  it('Back up without secrets: no passphrase; credentials typed into an entry are named (TR-095)', async () => {
    const posts: FakeCall[] = [];
    const typed = {
      ...BACKUP,
      secrets: undefined,
      servers: [{ name: 'files', env: { API_KEY: 'typed-in-value' } }],
    };
    fakeApi({
      ...routes(posts),
      'POST /api/backup/export': (call: FakeCall) => {
        posts.push(call);
        return { body: typed };
      },
    });
    const created = vi.fn(() => 'blob:backup');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }));
    const user = userEvent.setup();
    renderApp('/settings?tab=backups');
    const panel = await screen.findByRole('region', { name: 'Backup and restore' });
    await user.click(within(panel).getByRole('button', { name: 'Back up…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Back up' });
    const box = await within(dialog).findByRole('checkbox', { name: /Include their secrets \(1\)/ });
    expect(box).toBeChecked();
    await user.type(within(dialog).getByLabelText('Passphrase'), 'half');
    await user.click(box);
    expect(within(dialog).queryByLabelText('Passphrase')).toBeNull();
    expect(within(dialog).getByText(/without their values \(gh-token\)/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save backup' }));
    const left = await screen.findByRole('dialog', { name: 'The backup still holds credentials' });
    expect(posts[0]?.body).toEqual({ settings: false, secrets: false });
    expect(created).toHaveBeenCalled();
    expect(within(left).getByText('files: variable API_KEY')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('typed-in-value');
    await user.click(within(left).getAllByRole('button', { name: 'Close' })[0]!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('Restore: the file, its passphrase, the preview with choices, then the restore', async () => {
    const posts: FakeCall[] = [];
    fakeApi(routes(posts));
    const user = userEvent.setup();
    renderApp('/settings?tab=backups');
    const panel = await screen.findByRole('region', { name: 'Backup and restore' });
    await user.click(within(panel).getByRole('button', { name: 'Restore…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Restore a backup' });
    await user.upload(
      within(dialog).getByLabelText('Backup file'),
      new File(['{"hello": 1}'], 'other.json', { type: 'application/json' }),
    );
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('It is not an MCPier backup.');
    await user.upload(
      within(dialog).getByLabelText('Backup file'),
      new File([JSON.stringify(BACKUP)], 'backup.json', { type: 'application/json' }),
    );
    expect(
      await within(dialog).findByText(/2 servers, 1 profile, settings, 1 encrypted secret/),
    ).toBeInTheDocument();
    const preview = within(dialog).getByRole('button', { name: 'Preview' });
    expect(preview).toBeDisabled();
    // 54: Enter does nothing without the passphrase, and opens the backup with it. (jsdom does not
    // turn Enter into a submit when the button is outside the form; browsers do.)
    const enter = () => fireEvent.submit(within(dialog).getByLabelText('Passphrase').closest('form')!);
    enter();
    await user.type(within(dialog).getByLabelText('Passphrase'), 'a long passphrase');
    expect(posts).toHaveLength(0);
    enter();
    await waitFor(() => expect(posts[0]?.body).toEqual({ backup: BACKUP, passphrase: 'a long passphrase' }));

    const servers = await within(dialog).findByRole('region', { name: 'Servers in the backup' });
    expect(within(servers).getByText('Already here')).toBeInTheDocument();
    expect(within(servers).getByText(/is not found on this computer/)).toBeInTheDocument();
    // The moved path is listed under the server.
    const moved = within(servers).getByRole('list', { name: 'Paths moved for files' });
    expect(moved).toHaveTextContent('args[0]: C:\\Users\\bob\\files.js');
    // A clashing server is skipped unless chosen otherwise; a new one is restored.
    expect(within(dialog).getByRole('button', { name: 'Restore 1 server' })).toBeInTheDocument();
    await user.click(within(servers).getByRole('combobox', { name: 'What to do with github' }));
    await user.click(screen.getByRole('option', { name: 'Keep both (as github-2)' }));
    await user.click(within(dialog).getByRole('combobox', { name: 'What to do with the secret gh-token' }));
    await user.click(screen.getByRole('option', { name: "Overwrite with the backup's" }));
    await user.click(within(dialog).getByRole('button', { name: 'Restore 2 servers' }));
    await waitFor(() =>
      expect(posts[1]?.body).toEqual({
        backup: BACKUP,
        passphrase: 'a long passphrase',
        servers: { github: 'rename', files: 'add' },
        secrets: { 'gh-token': 'overwrite' },
        settings: false,
      }),
    );
    expect(await screen.findByText('Restored 2 servers')).toBeInTheDocument();
  });

  it('Restore names the texts for the model that restoring the settings changes (AC-8 of change 033)', async () => {
    fakeApi({
      ...routes([]),
      'POST /api/backup/preview': {
        ...PREVIEW,
        metaTexts: [{ name: 'call_tool' }, { name: 'execute', text: 'New \u202Etext.' }],
      },
    });
    const user = userEvent.setup();
    renderApp('/settings?tab=backups');
    const panel = await screen.findByRole('region', { name: 'Backup and restore' });
    await user.click(within(panel).getByRole('button', { name: 'Restore…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Restore a backup' });
    const { secrets: _secrets, ...plain } = BACKUP;
    const file = new File([JSON.stringify(plain)], 'b.json', { type: 'application/json' });
    fireEvent.change(within(dialog).getByLabelText('Backup file'), { target: { files: [file] } });
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Preview' })).toBeEnabled());
    await user.click(within(dialog).getByRole('button', { name: 'Preview' }));
    const settings = await within(dialog).findByRole('checkbox', { name: 'Restore settings' });
    expect(within(dialog).queryByRole('region', { name: 'Texts for the model' })).toBeNull();
    await user.click(settings);
    const texts = within(dialog).getByRole('region', { name: 'Texts for the model' });
    expect(
      within(texts)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(["call_toolback to MCPier's own", 'executeNew [U+202E]text.']);
  });

  it('Restore: your skills, one that is here kept unless it is to be replaced (change 034)', async () => {
    const { calls } = fakeApi({
      ...routes([]),
      'POST /api/backup/preview': {
        ...PREVIEW,
        servers: PREVIEW.servers.map((entry) => ({ ...entry, exists: true })),
        skills: [
          { name: 'notes', description: 'x', exists: true, same: false },
          { name: 'same', description: 'x', exists: true, same: true },
          { name: 'bad', description: '', exists: false, same: false, problem: 'it is damaged' },
        ],
      },
      'POST /api/backup/restore': {
        added: [],
        replaced: [],
        renamed: [],
        skipped: [],
        secretsStored: [],
        secretsKept: [],
        secretsMissing: [],
        profilesCreated: [],
        profilesUpdated: [],
        settings: false,
        signIn: [],
        restarted: [],
        skillsRestored: ['notes'],
        skillsKept: ['same'],
      },
    });
    const user = userEvent.setup();
    renderApp('/settings?tab=backups');
    const panel = await screen.findByRole('region', { name: 'Backup and restore' });
    await user.click(within(panel).getByRole('button', { name: 'Restore…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Restore a backup' });
    const { secrets: _secrets, ...plain } = BACKUP;
    const file = new File([JSON.stringify(plain)], 'b.json', { type: 'application/json' });
    fireEvent.change(within(dialog).getByLabelText('Backup file'), { target: { files: [file] } });
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Preview' })).toBeEnabled());
    await user.click(within(dialog).getByRole('button', { name: 'Preview' }));
    const skills = await within(dialog).findByRole('region', { name: 'Your skills' });
    expect(skills).toHaveTextContent('Here already, the same');
    expect(skills).toHaveTextContent('Cannot be restored: it is damaged');
    expect(within(dialog).getByRole('button', { name: 'Restore settings' })).toBeDisabled();
    await selectOption(user, within(skills).getByLabelText('What to do with the skill notes'), 'replace');
    await user.click(within(dialog).getByRole('button', { name: 'Restore skills' }));
    await waitFor(() =>
      expect(calls.find(({ path }) => path === '/api/backup/restore')?.body).toMatchObject({
        skills: { notes: 'replace' },
      }),
    );
  });

  it('Restore names what is still a Windows path (change 031)', async () => {
    const value = 'D:\\data\\x.db';
    fakeApi({
      ...routes([]),
      'POST /api/backup/preview': {
        ...PREVIEW,
        servers: PREVIEW.servers.map((entry) =>
          entry.name === 'files' ? { ...entry, foreignPaths: [{ field: 'args[1]', value }] } : entry,
        ),
        foreignSettingsPaths: [{ field: 'settings.extraPath[0]', value: 'C:\\Git\\bin' }],
      },
    });
    const user = userEvent.setup();
    renderApp('/settings?tab=backups');
    const panel = await screen.findByRole('region', { name: 'Backup and restore' });
    await user.click(within(panel).getByRole('button', { name: 'Restore…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Restore a backup' });
    const { secrets: _secrets, ...plain } = BACKUP;
    const file = new File([JSON.stringify(plain)], 'b.json', { type: 'application/json' });
    fireEvent.change(within(dialog).getByLabelText('Backup file'), { target: { files: [file] } });
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Preview' })).toBeEnabled());
    await user.click(within(dialog).getByRole('button', { name: 'Preview' }));
    expect(await within(dialog).findByText(value)).toBeInTheDocument();
    expect(dialog).toHaveTextContent(`Still a Windows path: ${value}`);
    expect(dialog).toHaveTextContent('Extra PATH folder: Still a Windows path: C:\\Git\\bin');
    // It does not stop the restore.
    expect(within(dialog).getByRole('button', { name: /^Restore \d/ })).toBeEnabled();
  });
});
