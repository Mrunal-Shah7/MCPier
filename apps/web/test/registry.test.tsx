// Sprint 10, Phase 4: the registry in the dashboard (decision 20). The From registry tab (search,
// results with namespace, chips and the deprecated badge, the hidden count and its toggle, details
// with links opening in a new tab, Add leading to the prefilled form with the notice and secrets in
// the secret picker), provenance on Server detail, the update badge, and the Update dialog.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { proposedSecretName, SLUG_MAX_LENGTH, slugProblem } from '@mcpier/shared';
import type {
  RegistryPrefillResponse,
  RegistrySearchResponse,
  RegistryServerResponse,
  RegistryUpdatesResponse,
  ServerDetailResponse,
} from '@mcpier/shared';
import { formFromPrefill, missingRequired } from '@/lib/registry';
import { fakeApi, renderApp, server, status, type FakeCall } from './helpers';

const SEARCH: RegistrySearchResponse = {
  results: [
    {
      name: 'ai.2kw/mcp-server',
      namespace: 'ai.2kw',
      publisher: '2kw.ai',
      official: true,
      title: '2kw.ai',
      description: 'EU-hosted AI platform.',
      version: '8.0.3',
      status: 'active',
      kinds: ['npm'],
    },
    {
      name: 'ai.old/thing',
      namespace: 'ai.old',
      publisher: 'old.ai',
      version: '1.0.0',
      status: 'deprecated',
      kinds: ['remote'],
    },
  ],
  hidden: [
    {
      name: 'ai.aliengiraffe/spotdb',
      namespace: 'ai.aliengiraffe',
      publisher: 'aliengiraffe.ai',
      version: '0.1.0',
      status: 'active',
      kinds: [],
      hidden: 'Runs in Docker, which MCPier does not run',
    },
  ],
};
const DETAILS: RegistryServerResponse = {
  server: SEARCH.results[0]!,
  websiteUrl: 'https://2kw.ai',
  repositoryUrl: 'https://github.com/2kw/mcp',
  options: [
    {
      kind: 'npm',
      available: true,
      identifier: '@2kw/ai-mcp-server',
      version: '8.0.3',
      transport: 'stdio',
      preview: 'npx -y @2kw/ai-mcp-server@8.0.3',
      variables: [
        {
          id: 'env:AI_2KW_API_KEY',
          location: 'env',
          key: 'AI_2KW_API_KEY',
          required: true,
          secret: true,
          description: 'API key',
        },
        { id: 'env:AI_2KW_MEMORY', location: 'env', key: 'AI_2KW_MEMORY', required: false, secret: false },
      ],
    },
  ],
  hiddenOptions: [],
};
const PREFILL: RegistryPrefillResponse = {
  entry: {
    name: 'mcp-server',
    description: 'EU-hosted AI platform.',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@2kw/ai-mcp-server@8.0.3'],
    env: {},
    registry: { name: 'ai.2kw/mcp-server', version: '8.0.3', option: 'npm' },
  },
  option: DETAILS.options[0]!,
  registry: { name: 'ai.2kw/mcp-server', version: '8.0.3', option: 'npm' },
  notice:
    "Registry servers are published by their authors. MCPier doesn't review them. This will run: npx -y @2kw/ai-mcp-server@8.0.3",
  missing: ['env:AI_2KW_API_KEY'],
};

describe('Add server → From registry', () => {
  it('search, results, hidden count and toggle, details with links, Add fills the form with the notice', async () => {
    const posts: FakeCall[] = [];
    const { calls } = fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [] },
      'GET /api/secrets': { secrets: [], missing: [] },
      'GET /api/profiles': { profiles: [] },
      'GET /api/registry/search': SEARCH,
      'GET /api/registry/server': DETAILS,
      'GET /api/registry/versions': {
        name: 'ai.2kw/mcp-server',
        versions: [
          { version: '8.0.3', status: 'active', isLatest: true },
          { version: '7.3.2', status: 'active', isLatest: false },
        ],
      },
      'POST /api/registry/prefill': (call: FakeCall) => {
        posts.push(call);
        return { body: PREFILL };
      },
    });
    const user = userEvent.setup();
    renderApp('/servers/new?tab=registry');
    await user.type(await screen.findByLabelText('Search the MCP registry'), '2kw');
    // The search is debounced: wait for the request for the whole text before using the results.
    await waitFor(() => expect(calls.some((call) => call.path.includes('q=2kw'))).toBe(true), {
      timeout: 5000,
    });
    const results = await screen.findByRole('list', { name: 'Registry results' });
    expect(within(results).getByText('2kw.ai')).toBeInTheDocument();
    expect(within(results).getByText('ai.2kw/')).toBeInTheDocument();
    expect(within(results).getByText('Deprecated')).toBeInTheDocument();
    // The badge is only on the maker's own; the other names who published it (TR-098).
    expect(within(results).getAllByText('Official')).toHaveLength(1);
    expect(results.querySelector('[data-registry-result="ai.2kw/mcp-server"]')).toHaveTextContent('Official');
    expect(within(results).getByText(/By old\.ai/)).toBeInTheDocument();
    expect(screen.getByText(/1 hidden: MCPier can't run it/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show' }));
    const hidden = screen.getByRole('list', { name: 'Hidden results' });
    // A result MCPier cannot run has no details to open.
    expect(within(hidden).queryByRole('button')).toBeNull();
    expect(within(hidden).getByText('Runs in Docker, which MCPier does not run')).toBeInTheDocument();

    await user.click(within(results).getByRole('button', { name: 'More details: 2kw.ai' }));
    const details = await screen.findByRole('region', { name: 'Registry server details' });
    expect(
      await within(details).findByText('npx -y @2kw/ai-mcp-server@8.0.3', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(within(details).getByText('Required')).toBeInTheDocument();
    const repository = within(details).getByRole('link', { name: /Repository/ });
    expect(repository).toHaveAttribute('target', '_blank');
    expect(repository).toHaveAttribute('rel', 'noreferrer noopener');
    await user.click(within(details).getByRole('combobox', { name: 'Version' }));
    expect(screen.getByRole('option', { name: '7.3.2' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(within(details).getByRole('button', { name: 'Add…' }));
    await waitFor(() =>
      expect(posts[0]?.body).toEqual({ name: 'ai.2kw/mcp-server', version: '8.0.3', option: 'npm' }),
    );
    const notice = await screen.findByRole('note', { name: 'Registry notice' });
    expect(notice).toHaveTextContent(
      "Registry servers are published by their authors. MCPier doesn't review them. This will run: npx -y @2kw/ai-mcp-server@8.0.3",
    );
    expect(screen.getByLabelText('Name')).toHaveValue('mcp-server');
    expect(screen.getByDisplayValue('AI_2KW_API_KEY')).toBeInTheDocument();
  });

  it('an empty box lists recently updated servers, with icons, the Added marker, Load more and arrow keys', async () => {
    const recent = (names: string[], cursor?: string): RegistrySearchResponse => ({
      recent: true,
      results: names.map((name, index) => ({
        name: `io.example/${name}`,
        namespace: 'io.example',
        publisher: 'example.io',
        title: name,
        version: '1.0.0',
        status: 'active',
        kinds: ['npm'],
        updatedAt: new Date(Date.now() - (index + 1) * 3_600_000).toISOString(),
        ...(name === 'alpha' ? { icon: true } : {}),
      })),
      hidden: [],
      ...(cursor ? { nextCursor: cursor } : {}),
    });
    const { calls } = fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [] },
      'GET /api/registry/updates': {
        enabled: true,
        servers: [
          {
            server: 'beta',
            registry: { name: 'io.example/beta', version: '1.0.0', option: 'npm' },
            available: false,
          },
        ],
      } satisfies RegistryUpdatesResponse,
      'GET /api/registry/search': (call: FakeCall) => ({
        body: call.path.includes('cursor=recent%3A30')
          ? recent(['gamma'])
          : recent(['alpha', 'beta'], 'recent:30'),
      }),
      'GET /api/registry/server': {
        ...DETAILS,
        server: { ...DETAILS.server, name: 'io.example/beta', title: 'beta' },
      },
      'GET /api/registry/versions': { name: 'io.example/beta', versions: [] },
    });
    const user = userEvent.setup();
    renderApp('/servers/new?tab=registry');
    const results = await screen.findByRole('list', { name: 'Registry results' });
    expect(screen.getByRole('heading', { name: 'Recently updated' })).toBeInTheDocument();
    expect(calls.find((call) => call.path.startsWith('/api/registry/search'))?.path).toContain('recent=1');
    expect(within(results).getByText('Updated 1 h ago')).toBeInTheDocument();

    // The icon the registry names comes from the gateway; a server without one has the letter tile.
    const alpha = results.querySelector('[data-registry-result="io.example/alpha"]')!;
    expect(alpha.querySelector('img')?.getAttribute('src')).toMatch(
      /^\/api\/registry\/icon\?name=io\.example%2Falpha&version=1\.0\.0&theme=light$/,
    );
    const beta = results.querySelector('[data-registry-result="io.example/beta"]')!;
    expect(beta.querySelector('img')).toBeNull();
    expect(beta.querySelector('[data-tile="letter"]')).not.toBeNull();
    // Added: already a server here (from the registry).
    expect(await within(beta as HTMLElement).findByText('Added')).toBeInTheDocument();
    expect(within(alpha as HTMLElement).queryByText('Added')).toBeNull();

    // The arrow keys move between rows; Enter opens the details inside the row.
    await user.click(screen.getByLabelText('Search the MCP registry'));
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('button', { name: 'More details: alpha' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    const more = screen.getByRole('button', { name: 'More details: beta' });
    expect(more).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(more).toHaveAttribute('aria-expanded', 'true');
    const details = await within(beta as HTMLElement).findByRole('region', {
      name: 'Registry server details',
    });
    expect(await within(details).findByText('npx -y @2kw/ai-mcp-server@8.0.3')).toBeInTheDocument();
    // Opening the details asks for the website's favicon of a server without its own icon.
    expect(beta.querySelector('img')?.getAttribute('src')).toContain('website=1');
    await user.keyboard('{Escape}');
    expect(more).toHaveAttribute('aria-expanded', 'false');

    await user.click(screen.getByRole('button', { name: 'Load more' }));
    // The new rows arrive and focus moves to the first of them; Home goes back to the top.
    const gamma = await within(results).findByRole('button', { name: 'More details: gamma' });
    await waitFor(() => expect(gamma).toHaveFocus());
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    await user.keyboard('{Home}');
    expect(screen.getByRole('button', { name: 'More details: alpha' })).toHaveFocus();
    await user.keyboard('{End}');
    expect(gamma).toHaveFocus();
  });

  it('a registry that cannot be reached shows the short error with Retry', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [] },
      'GET /api/registry/search': () => ({
        status: 502,
        body: {
          error: {
            code: 'registry_unavailable',
            message: "Couldn't reach the MCP registry. Try again in a moment.",
          },
        },
      }),
    });
    renderApp('/servers/new?tab=registry');
    expect(
      await screen.findByText("Couldn't reach the MCP registry. Try again in a moment."),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

const UPDATES: RegistryUpdatesResponse = {
  enabled: true,
  servers: [
    {
      server: 'files',
      registry: { name: 'io.github.owner/files', version: '1.0.0', option: 'npm' },
      latest: '1.1.0',
      available: true,
    },
  ],
};

describe('the registry form check', () => {
  it('Save is blocked while a URL part or a required argument is not filled in', () => {
    const { form, draft } = formFromPrefill({
      ...PREFILL,
      entry: {
        name: 'biel',
        transport: 'http',
        url: 'https://mcp.biel.ai/v2/{project_slug}/mcp',
        headers: {},
      },
      option: { ...DETAILS.options[0]!, kind: 'remote', transport: 'http', variables: [] },
    });
    expect(missingRequired(form, draft)).toEqual(['project_slug in the URL']);
    expect(missingRequired({ ...form, url: 'https://mcp.biel.ai/v2/docs/mcp' }, draft)).toEqual([]);
    const npm = formFromPrefill(PREFILL);
    expect(missingRequired({ ...npm.form, args: ['-y', 'x@1', '<project>'] }, npm.draft)).toEqual([
      'the argument <project>',
      'AI_2KW_API_KEY',
    ]);
  });
});

describe('provenance and updates', () => {
  it('the Servers page shows the update badge', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server()] },
      'GET /api/registry/updates': UPDATES,
    });
    renderApp('/servers');
    expect(await screen.findByText('Update 1.1.0')).toBeInTheDocument();
  });

  it('Server detail shows the provenance, and Update shows the plan and needs the new required value', async () => {
    const detail: ServerDetailResponse = {
      server: server(),
      config: {
        name: 'files',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@owner/files@1.0.0'],
        env: {},
        enabled: true,
        timeoutMs: 60000,
        startupTimeoutMs: 90000,
        disabledTools: [],
        protocol: 'auto',
        registry: { name: 'io.github.owner/files', version: '1.0.0', option: 'npm' },
      } as never,
      tools: [],
    };
    const calls: FakeCall[] = [];
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server()] },
      'GET /api/servers/files': detail,
      'GET /api/registry/updates': UPDATES,
      'POST /api/servers/files/update/plan': {
        server: 'files',
        from: '1.0.0',
        to: '1.1.0',
        before: 'npx -y @owner/files@1.0.0',
        after: 'npx -y @owner/files@1.1.0',
        added: [{ id: 'env:REGION', location: 'env', key: 'REGION', required: true, secret: false }],
        removed: [{ id: 'env:MODE', location: 'env', key: 'MODE', required: false, secret: false }],
        required: ['env:REGION'],
        inputs: [{ id: 'env:REGION', location: 'env', key: 'REGION', required: true, secret: false }],
      },
      'POST /api/servers/files/update': (call: FakeCall) => {
        calls.push(call);
        return { body: { server: server() } };
      },
    });
    const user = userEvent.setup();
    renderApp('/servers/files');
    const line = await screen.findByText('From the MCP registry:');
    const provenance = line.parentElement!;
    expect(within(provenance).getByText('io.github.owner/')).toBeInTheDocument();
    expect(within(provenance).getByText('1.0.0')).toBeInTheDocument();
    await user.click(await within(provenance).findByRole('button', { name: 'Update 1.1.0' }));
    const dialog = await screen.findByRole('dialog', { name: 'Update files' });
    expect(await within(dialog).findByText('npx -y @owner/files@1.1.0')).toBeInTheDocument();
    expect(within(dialog).getByText('No longer used: MODE')).toBeInTheDocument();
    const update = within(dialog).getByRole('button', { name: 'Update' });
    expect(update).toBeDisabled();
    await user.type(within(dialog).getByLabelText('REGION'), 'eu');
    await user.click(update);
    await waitFor(() => expect(calls[0]?.body).toEqual({ to: '1.1.0', values: { 'env:REGION': 'eu' } }));
  });

  it('57: a new secret of an update gets a name that fits, however long the variable is', async () => {
    const key = 'A_VERY_LONG_VARIABLE_NAME_FOR_THE_ACCESS_TOKEN_OF_THIS_SERVICE';
    const variable = { id: `env:${key}`, location: 'env', key, required: true, secret: true };
    const sent: FakeCall[] = [];
    const stored = Object.fromEntries(
      [proposedSecretName('files', key)].map((name) => [
        `PUT /api/secrets/${name}`,
        (call: FakeCall) => {
          sent.push(call);
          return { body: { secrets: [], missing: [] } };
        },
      ]),
    );
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server()] },
      'GET /api/servers/files': {
        server: server(),
        config: {
          name: 'files',
          transport: 'stdio',
          command: 'npx',
          args: ['-y', '@owner/files@1.0.0'],
          env: {},
          enabled: true,
          timeoutMs: 60000,
          startupTimeoutMs: 90000,
          disabledTools: [],
          protocol: 'auto',
          registry: { name: 'io.github.owner/files', version: '1.0.0', option: 'npm' },
        },
        tools: [],
      },
      'GET /api/registry/updates': UPDATES,
      'POST /api/servers/files/update/plan': {
        server: 'files',
        from: '1.0.0',
        to: '1.1.0',
        before: 'a',
        after: 'b',
        added: [variable],
        removed: [],
        required: [variable.id],
        inputs: [variable],
      },
      ...stored,
      'POST /api/servers/files/update': (call: FakeCall) => {
        sent.push(call);
        return { body: { server: server() } };
      },
    });
    const user = userEvent.setup();
    renderApp('/servers/files');
    await user.click(await screen.findByRole('button', { name: 'Update 1.1.0' }));
    const dialog = await screen.findByRole('dialog', { name: 'Update files' });
    await user.type(await within(dialog).findByLabelText(new RegExp(key)), 'mcpiertest-value');
    await user.click(within(dialog).getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    const name = decodeURIComponent(sent[0]!.path.split('/').at(-1)!);
    expect(name.length).toBeLessThanOrEqual(SLUG_MAX_LENGTH);
    expect(slugProblem(name)).toBeUndefined();
    expect(sent[1]!.body).toEqual({ to: '1.1.0', values: { [variable.id]: `secret:${name}` } });
  });

  it('a deprecated or gone server shows its note and no update', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server()] },
      'GET /api/servers/files': {
        server: server(),
        config: {
          name: 'files',
          transport: 'stdio',
          command: 'x',
          args: [],
          env: {},
          enabled: true,
          timeoutMs: 60000,
          startupTimeoutMs: 90000,
          disabledTools: [],
          protocol: 'auto',
          registry: { name: 'io.github.owner/files', version: '1.0.0', option: 'npm' },
        },
        tools: [],
      },
      'GET /api/registry/updates': {
        enabled: true,
        servers: [
          { ...UPDATES.servers[0]!, available: false, note: 'This server is no longer in the MCP registry.' },
        ],
      },
    });
    renderApp('/servers/files');
    expect(await screen.findByText('This server is no longer in the MCP registry.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Update/ })).toBeNull();
  });
});
