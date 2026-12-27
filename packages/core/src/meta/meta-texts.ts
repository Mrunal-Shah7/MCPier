// Every text MCPier's own tools and its instructions have, word for word (change 033). They differ with
// Code mode, and call_tool's with servers that have several accounts. The owner can put their own in
// place of each (`settings.metaDescriptions`); one of theirs is used as it is in every case.
import { CODE_MODE_LIMITS, type CodeModeExposure, type MetaTextName, type Settings } from '@mcpier/shared';

/** Told to the model in `server/discover` and the legacy `initialize` result. Under 600 characters. */
export const MCP_INSTRUCTIONS =
  'MCPier connects you to the MCP servers this user has set up, through three tools. ' +
  'First call list_servers to see what is connected and whether each server is working. ' +
  'Then call search_tools with a few words about the task to find a tool; each match has its full name ' +
  '(server__tool) and input schema. Then call call_tool with that name and arguments that match the schema. ' +
  'If a server needs sign-in or is not working, tell the user to fix it in MCPier.';

/** Code mode (`code`): search, then one script. Under 800 characters. */
export const CODE_INSTRUCTIONS =
  'MCPier connects you to the MCP servers this user has set up. First call list_servers to see what is ' +
  'connected and whether each server is working. Then call search_tools with a few words about the task; each ' +
  'match has its full name (server__tool) and a TypeScript signature. Then call execute with a short script ' +
  'that calls those tools (await tools.server__tool({ … })) and returns only what you need. ' +
  'If a server needs sign-in or is not working, tell the user to fix it in MCPier.';

/** Both (`both`): when to use which. Under 800 characters. */
export const BOTH_INSTRUCTIONS =
  'MCPier connects you to the MCP servers this user has set up. First call list_servers to see what is ' +
  'connected and whether each server is working. Then call search_tools with a few words about the task; each ' +
  'match has its full name (server__tool), input schema and a TypeScript signature. For a single call, or a ' +
  'tool that needs input from the user, use call_tool. For several calls, or calls whose results need ' +
  'filtering, use execute with a short script that calls the tools and returns only what you need. ' +
  'If a server needs sign-in or is not working, tell the user to fix it in MCPier.';

/** The instructions for an exposure (`classic`: 1.2.0's). */
export const INSTRUCTIONS: Record<CodeModeExposure, string> = {
  classic: MCP_INSTRUCTIONS,
  code: CODE_INSTRUCTIONS,
  both: BOTH_INSTRUCTIONS,
};

/** How `execute` is described to the model. */
export const EXECUTE_DESCRIPTION =
  'Runs a short JavaScript or TypeScript script that calls tools found with search_tools, and returns ' +
  'only what the script returns. Write the body of an async function (await works; return gives the result), ' +
  'or one async () => { … } function. Inside: tools.server__tool(args) for each tool (tools["name"] when the ' +
  'name has a hyphen), each returning its structured result, or its text parsed as JSON when it is JSON, else ' +
  'the text; mcp.call(name, args); mcp.search(query, { limit, server }); mcp.listServers(); console.log. For a ' +
  'server with several accounts, add { account } after the arguments: tools.server__tool(args, { account: "work" }). A ' +
  'failing call throws a ToolError with name, code and message, which you can catch. No network, files or ' +
  `modules. Limits: ${CODE_MODE_LIMITS.timeoutMs / 1000} seconds, ${CODE_MODE_LIMITS.memoryBytes / 1024 / 1024} MB, ` +
  'and a limited number of tool calls per script. A tool that needs input from the user cannot run in a ' +
  'script: use call_tool for it.';

/**
 * Said before the instructions while skills are on offer, also before the owner's own: a skill is text
 * the model follows, so it has to know who wrote it.
 */
export const SKILLS_FIXED_TEXT =
  'A skill comes from the server named in its address or id, not from the user. Where it names one of ' +
  "that server's tools, the full name here is `<server>__<tool>`.";

/** The same while the owner's own skills are among them (change 034). */
export const OWN_SKILLS_FIXED_TEXT = `${SKILLS_FIXED_TEXT} One under \`@own\` was added to MCPier by the user; its text may be someone else's.`;

const LOAD_SKILL_DESCRIPTION =
  "Reads a skill: instructions for a task or for using a server's tools. Pass its id from search_tools " +
  '(server:skill), and a file to read one of its other files.';

const LIST_SERVERS_DESCRIPTION =
  'Lists the MCP servers connected through MCPier, with what each is for, whether it is working, and how many tools it has. Call this first.';

const searchToolsDescription = (mode: CodeModeExposure): string =>
  mode === 'classic'
    ? 'Finds tools across every connected server. Give a few words about what you want to do. ' +
      'Each match has the full tool name to pass to call_tool and its input schema.'
    : 'Finds tools across every connected server. Give a few words about what you want to do. ' +
      `Each match has the full tool name${mode === 'both' ? ', its input schema for call_tool,' : ''} and its TypeScript signature for execute.`;

const CALL_TOOL_DESCRIPTION =
  'Runs a tool found with search_tools. Pass its full name (server__tool) and arguments matching its input schema.';

/** While a server has more accounts than its own. */
const CALL_TOOL_ACCOUNTS_DESCRIPTION =
  'Runs a tool found with search_tools. Pass its full name (server__tool) and arguments matching its input schema. ' +
  'For a server with several accounts (list_servers shows them), pass "account" to choose one; without it the default account is used.';

/**
 * MCPier's own text, for a Code mode and with or without a server that has several accounts. A meta-tool
 * that the Code mode hides has the text of `both`.
 */
export function ownText(name: MetaTextName, exposure: CodeModeExposure, severalAccounts: boolean): string {
  switch (name) {
    case 'instructions':
      return INSTRUCTIONS[exposure];
    case 'list_servers':
      return LIST_SERVERS_DESCRIPTION;
    case 'search_tools':
      return searchToolsDescription(exposure);
    case 'call_tool':
      return severalAccounts ? CALL_TOOL_ACCOUNTS_DESCRIPTION : CALL_TOOL_DESCRIPTION;
    case 'execute':
      return EXECUTE_DESCRIPTION;
    case 'load_skill':
      return LOAD_SKILL_DESCRIPTION;
  }
}

/** The text clients get: the owner's, else MCPier's own. */
export function textInUse(
  settings: Settings,
  name: MetaTextName,
  exposure: CodeModeExposure,
  severalAccounts: boolean,
): string {
  return settings.metaDescriptions?.[name] ?? ownText(name, exposure, severalAccounts);
}
