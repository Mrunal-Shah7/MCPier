// Settings → Tools & search → Texts for the model (change 033): what clients get, editing one text at
// a time with its own Save, Restore default with its question, the limits, leaving with a changed text,
// and live changes while a text is open.
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultConfig, type MetaText, type MetaTextName, type MetaTextsResponse } from '@mcpier/shared';
import { currentLocation, fakeApi, renderApp, status, type FakeCall } from './helpers';

const OWN: Record<MetaTextName, string> = {
  instructions: 'MCPier connects you.',
  list_servers: 'Lists the servers.',
  search_tools: 'Finds tools.',
  call_tool: 'Runs a tool.',
  execute: 'Runs a script.',
  load_skill: 'Reads a skill.',
};
const TITLES: Partial<Record<MetaTextName, string>> = {
  list_servers: 'List connected servers',
  search_tools: 'Search tools',
  call_tool: 'Call a tool',
  execute: 'Run a script',
  load_skill: 'Read a skill',
};

/** A gateway that keeps the texts, as `GET /api/meta-texts` and `PATCH /api/settings` do. */
function gateway(edited: Partial<Record<MetaTextName, string>> = {}) {
  const state = { edited: { ...edited }, hidden: new Set<MetaTextName>(), fail: false };
  const texts = (): MetaTextsResponse => ({
    texts: (Object.keys(OWN) as MetaTextName[])
      .filter((name) => !state.hidden.has(name))
      .map((name): MetaText => ({
        name,
        ...(TITLES[name] ? { title: TITLES[name] } : {}),
        text: state.edited[name] ?? OWN[name],
        own: OWN[name],
        edited: state.edited[name] !== undefined,
        ...(name === 'instructions'
          ? {}
          : {
              inputSchema:
                name === 'search_tools'
                  ? {
                      type: 'object',
                      properties: { query: { description: 'What you want to do' }, limit: {} },
                      required: ['query'],
                    }
                  : { type: 'object' },
            }),
      })),
    anyEdited: Object.keys(state.edited).length > 0,
  });
  const settings = () => ({ ...defaultConfig().settings, metaDescriptions: { ...state.edited } });
  const { calls } = fakeApi({
    'GET /api/status': status(),
    'GET /api/servers': { servers: [] },
    'GET /api/settings': () => ({ body: { settings: settings() } }),
    'GET /api/meta-texts': () => ({ body: texts() }),
    'PATCH /api/settings': (call: FakeCall) => {
      if (state.fail)
        return { status: 400, body: { error: { code: 'invalid_request', message: 'The disk is full.' } } };
      const sent = (call.body as { metaDescriptions: Record<MetaTextName, string | null> }).metaDescriptions;
      for (const [name, text] of Object.entries(sent) as [MetaTextName, string | null][]) {
        if (text === null) delete state.edited[name];
        else state.edited[name] = text;
      }
      return { body: { settings: settings(), notes: [] } };
    },
  });
  return { state, saves: () => calls.filter((call) => call.method === 'PATCH').map((call) => call.body) };
}

async function openPanel() {
  const view = renderApp('/settings?tab=tools');
  const panel = await screen.findByRole('region', { name: 'Texts for the model' });
  await within(panel).findByRole('button', { name: 'Edit Instructions' });
  const block = (name: string) => within(within(panel).getByRole('listitem', { name }));
  return { ...view, panel, block, user: userEvent.setup() };
}

afterEach(() => vi.restoreAllMocks());

describe('Settings: Texts for the model', () => {
  it('shows the instructions and each tool with its title, text and inputs (AC-2)', async () => {
    gateway();
    const { panel, block, user } = await openPanel();
    expect(
      within(panel)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(['Instructions', 'list_servers', 'search_tools', 'call_tool', 'execute', 'load_skill']);
    expect(block('search_tools').getByText('Search tools')).toBeInTheDocument();
    expect(block('search_tools').getByLabelText('Text of search_tools')).toHaveTextContent('Finds tools.');
    expect(within(panel).queryByText('Edited')).toBeNull();
    expect(within(panel).queryByText(/stays the same in every Code mode/)).toBeNull();
    await user.click(block('search_tools').getByRole('button', { name: 'Inputs, search_tools' }));
    expect(await block('search_tools').findByText('What you want to do')).toBeInTheDocument();
    expect(block('search_tools').getByText('required')).toBeInTheDocument();
    await user.click(block('execute').getByRole('button', { name: 'Inputs, execute' }));
    expect(await block('execute').findByText('No inputs.')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Tools page' })).toHaveAttribute('href', '/tools');
  });

  it('saves one text on its own, trimmed, and marks it (AC-3, AC-10)', async () => {
    const { saves } = gateway();
    const { panel, block, user } = await openPanel();
    await user.click(block('search_tools').getByRole('button', { name: 'Edit search_tools' }));
    const box = block('search_tools').getByRole('textbox', { name: 'Text of search_tools' });
    const save = block('search_tools').getByRole('button', { name: 'Save' });
    expect(box).toHaveValue('Finds tools.');
    expect(box).toHaveFocus();
    expect(save).toBeDisabled();
    // One at a time.
    expect(block('call_tool').getByRole('button', { name: 'Edit call_tool' })).toBeDisabled();
    // Only blank space at the ends: nothing to save.
    await user.type(box, '  ');
    expect(save).toBeDisabled();
    await user.clear(box);
    await user.type(box, ' Busca, señor. ');
    expect(block('search_tools').getByText('1,987 characters left')).toBeInTheDocument();
    await user.click(save);
    expect(await block('search_tools').findByText('Edited')).toBeInTheDocument();
    expect(saves()).toEqual([{ metaDescriptions: { search_tools: 'Busca, señor.' } }]);
    expect(block('search_tools').queryByRole('textbox')).toBeNull();
    expect(within(panel).getByText(/stays the same in every Code mode/)).toBeInTheDocument();
    await user.click(
      block('search_tools').getByRole('button', { name: "Show MCPier's own text, search_tools" }),
    );
    expect(
      await block('search_tools').findByLabelText("MCPier's own text of search_tools"),
    ).toHaveTextContent('Finds tools.');
  });

  it('refuses an empty and a too long text, and saves 1 and 2,000 characters (AC-5)', async () => {
    const { saves } = gateway();
    const { block, user } = await openPanel();
    const edit = async (value: string) => {
      const box = block('list_servers').getByRole('textbox');
      await user.clear(box);
      if (value) {
        await user.click(box);
        await user.paste(value);
      }
    };
    await user.click(block('list_servers').getByRole('button', { name: 'Edit list_servers' }));
    const save = () => block('list_servers').getByRole('button', { name: 'Save' });
    for (const [value, message, left] of [
      ['', 'Write a text, or use Restore default.', '2,000 characters left'],
      ['   ', 'Write a text, or use Restore default.', '2,000 characters left'],
      ['x'.repeat(2001), 'At most 2,000 characters.', '-1 characters left'],
    ] as const) {
      await edit(value);
      expect(block('list_servers').getByRole('alert')).toHaveTextContent(message);
      expect(block('list_servers').getByText(left)).toBeInTheDocument();
      expect(save()).toBeDisabled();
    }
    await edit('x'.repeat(2000));
    await user.click(save());
    await user.click(await block('list_servers').findByRole('button', { name: 'Edit list_servers' }));
    await edit('x');
    await user.click(save());
    await waitFor(() => expect(saves()).toHaveLength(2));
    expect(saves()[1]).toEqual({ metaDescriptions: { list_servers: 'x' } });
  });

  it("asks before it goes back to MCPier's own text (AC-4)", async () => {
    const { saves } = gateway({ instructions: 'Mine.', call_tool: 'Mine too.' });
    const { block, user } = await openPanel();
    const restore = () =>
      block('Instructions').getByRole('button', { name: 'Restore default for Instructions' });
    await user.click(restore());
    const question = await screen.findByRole('alertdialog', { name: "Go back to MCPier's own text?" });
    expect(question).toHaveTextContent('Yours is deleted.');
    await user.click(within(question).getByRole('button', { name: 'Cancel' }));
    expect(saves()).toEqual([]);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await user.click(restore());
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Restore default' }),
    );
    await waitFor(() => expect(block('Instructions').queryByText('Edited')).toBeNull());
    expect(block('Instructions').getByLabelText('Text of Instructions')).toHaveTextContent(OWN.instructions);
    expect(saves()).toEqual([{ metaDescriptions: { instructions: null } }]);
    expect(block('call_tool').getByText('Edited')).toBeInTheDocument();
  });

  it('Cancel drops the change; an error keeps the box open with the text', async () => {
    const { state, saves } = gateway();
    const { block, user } = await openPanel();
    const edit = () => user.click(block('execute').getByRole('button', { name: 'Edit execute' }));
    await edit();
    await user.type(block('execute').getByRole('textbox'), ' More.');
    await user.click(block('execute').getByRole('button', { name: 'Cancel' }));
    expect(block('execute').getByLabelText('Text of execute')).toHaveTextContent('Runs a script.');
    expect(saves()).toEqual([]);
    state.fail = true;
    await edit();
    await user.type(block('execute').getByRole('textbox'), ' More.');
    await user.click(block('execute').getByRole('button', { name: 'Save' }));
    expect(await block('execute').findByText(/The disk is full/)).toBeInTheDocument();
    expect(block('execute').getByRole('textbox')).toHaveValue('Runs a script. More.');
  });

  it('a live change neither closes nor changes the open box, even when the tool is hidden', async () => {
    const { state, saves } = gateway({ execute: 'Mine.' });
    const { block, user, events } = await openPanel();
    await user.click(block('execute').getByRole('button', { name: 'Edit execute' }));
    await user.type(block('execute').getByRole('textbox'), ' And more.');
    state.hidden.add('execute');
    state.edited.search_tools = 'From another page.';
    act(() => events.emit({ type: 'settings_changed', data: {} } as never));
    expect(await screen.findByText('From another page.')).toBeInTheDocument();
    expect(block('execute').getByRole('textbox')).toHaveValue('Mine. And more.');
    expect(
      block('execute').getByText('Clients do not see this tool in the current Code mode.'),
    ).toBeInTheDocument();
    await user.click(block('execute').getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('listitem', { name: 'execute' })).toBeNull());
    expect(saves()).toEqual([{ metaDescriptions: { execute: 'Mine. And more.' } }]);
  });

  it('asks once before leaving with a changed text, not with an open one', async () => {
    gateway();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { panel, block, user } = await openPanel();
    const leave = () => user.click(within(panel).getByRole('link', { name: 'Tools page' }));
    await user.click(block('call_tool').getByRole('button', { name: 'Edit call_tool' }));
    await user.type(block('call_tool').getByRole('textbox'), ' More.');
    await leave();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(currentLocation()).toBe('/settings?tab=tools');
    await user.click(block('call_tool').getByRole('button', { name: 'Cancel' }));
    await leave();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(currentLocation()).toBe('/tools');
  });

  it('writes out what is hidden in a text, but edits the text itself', async () => {
    gateway({ search_tools: 'a\u202Eb' });
    const { block, user } = await openPanel();
    expect(block('search_tools').getByLabelText('Text of search_tools')).toHaveTextContent('a[U+202E]b');
    await user.click(block('search_tools').getByRole('button', { name: 'Edit search_tools' }));
    expect(block('search_tools').getByRole('textbox')).toHaveValue('a\u202Eb');
  });

  it('compares with the text in use, and asks nothing while only another page changed it', async () => {
    const { state, saves } = gateway({ search_tools: 'X' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { panel, block, user, events } = await openPanel();
    await user.click(block('search_tools').getByRole('button', { name: 'Edit search_tools' }));
    const save = () => block('search_tools').getByRole('button', { name: 'Save' });
    expect(save()).toBeDisabled();
    state.edited.search_tools = 'Y';
    act(() => events.emit({ type: 'settings_changed', data: {} } as never));
    await waitFor(() => expect(save()).toBeEnabled());
    await user.click(save());
    await waitFor(() => expect(saves()).toEqual([{ metaDescriptions: { search_tools: 'X' } }]));
    await user.click(await block('search_tools').findByRole('button', { name: 'Edit search_tools' }));
    state.edited.search_tools = 'Z';
    act(() => events.emit({ type: 'settings_changed', data: {} } as never));
    await waitFor(() => expect(save()).toBeEnabled());
    await user.click(within(panel).getByRole('link', { name: 'Tools page' }));
    expect(confirm).not.toHaveBeenCalled();
  });

  it('gives the focus back to Edit after Save, Cancel and Restore default', async () => {
    gateway();
    const { block, user } = await openPanel();
    const edit = () => block('call_tool').getByRole('button', { name: 'Edit call_tool' });
    await user.click(edit());
    await user.click(block('call_tool').getByRole('button', { name: 'Cancel' }));
    expect(edit()).toHaveFocus();
    await user.click(edit());
    await user.type(block('call_tool').getByRole('textbox'), ' More.');
    await user.click(block('call_tool').getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(edit()).toHaveFocus());
    await user.click(block('call_tool').getByRole('button', { name: 'Restore default for call_tool' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Restore default' }),
    );
    await waitFor(() => expect(edit()).toHaveFocus());
  });

  it('says so when the texts cannot be loaded', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/settings': { settings: defaultConfig().settings },
      'GET /api/meta-texts': () => ({ status: 500, body: { error: { code: 'internal', message: 'Oops.' } } }),
    });
    renderApp('/settings?tab=tools');
    expect(await screen.findByText('Cannot load the texts')).toBeInTheDocument();
  });
});
