import { currentVersion, DESCRIPTION, NAME, NPM, ORIGIN, REPOSITORY, sections } from '../lib/site.js';

/** The list of the pages for language models (https://llmstxt.org). */
export async function GET(): Promise<Response> {
  const [, ...rest] = await sections();
  const lists = rest.map(
    (section) =>
      `## ${section.title}\n\n${section.pages
        .map((page) => `- [${page.name}](${ORIGIN}${page.url}): ${page.description}`)
        .join('\n')}\n`,
  );
  return new Response(`# ${NAME}

> ${DESCRIPTION}

${NAME} is a free, open-source program for Windows 10 and 11 and for Linux. It runs on your own computer, connects to your MCP servers, and gives Claude Code, Claude Desktop, Codex, Grok Build (formerly Cursor), VS Code, GitHub Copilot, Devin, Cline, OpenCode and other MCP clients one address for all of them. The npm package is \`mcpier-gateway\`; the command is \`mcpier\`. The current version is ${await currentVersion()}.

- [Source code](${REPOSITORY})
- [npm package](${NPM})

${lists.join('\n')}`);
}
