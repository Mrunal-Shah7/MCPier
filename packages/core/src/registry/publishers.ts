// Who published a registry entry, and which publishers are the makers of a well-known product (change
// 046). The registry lets only the GitHub account `x` publish `io.github.x/…` and only the owner of
// notion.com publish `com.notion/…`, so a namespace says for certain who it was. Whether that is the
// maker of what somebody searches for is not in the registry: `al.square` is no part of Square. So
// "official" comes from the list here, and only from it.
import { getDomainWithoutSuffix } from 'tldts';

/**
 * The publishers known to be a product's maker, by namespace in lower case. Each was looked up in the
 * registry on 2026-12-29. Add one only after checking that the account or domain is the maker's.
 */
const OFFICIAL_PUBLISHERS: ReadonlySet<string> = new Set([
  'ai.exa',
  'ai.perplexity',
  'app.linear',
  'co.huggingface',
  'com.airtable',
  'com.amplitude',
  'com.apify',
  'com.atlassian',
  'com.auth0',
  'com.canva.mcp',
  'com.circleci',
  'com.cloudflare.mcp',
  'com.digitalocean',
  'com.figma.mcp',
  'com.gitlab',
  'com.microsoft',
  'com.monday',
  'com.neon',
  'com.notion',
  'com.paypal.mcp',
  'com.posthog',
  'com.postman',
  'com.resend',
  'com.stackoverflow.mcp',
  'com.stripe',
  'com.supabase',
  'com.vercel',
  'com.webflow',
  'com.wix',
  'com.zapier',
  'io.github.airbytehq',
  'io.github.algolia',
  'io.github.aws',
  'io.github.awslabs',
  'io.github.azure',
  'io.github.brave',
  'io.github.browserbase',
  'io.github.buildkite',
  'io.github.clickhouse',
  'io.github.firecrawl',
  'io.github.getsentry',
  'io.github.github',
  'io.github.grafana',
  'io.github.hashicorp',
  'io.github.microsoft',
  // The MCP project itself: the reference servers (filesystem, memory, fetch, …).
  'io.github.modelcontextprotocol',
  'io.github.pagerduty',
  'io.github.paypal',
  'io.github.perplexityai',
  'io.github.posthog',
  'io.github.redis',
  'io.github.snowflake-labs',
  'io.github.snyk',
  'io.github.tavily-ai',
  'io.github.upstash',
  'io.github.vercel',
  'io.github.zoom',
  'io.prisma',
  'io.qdrant',
  'io.sanity.www',
  'io.snyk',
  'net.todoist',
]);

/**
 * What people search for when the maker's name is another word: the official servers for it, by their name
 * in the registry. Asked for by name when a search did not bring them.
 */
const OFFICIAL_FOR: Readonly<Record<string, readonly string[]>> = {
  aws: ['io.github.aws/aws-mcp'],
  azure: ['com.microsoft/azure'],
  confluence: ['com.atlassian/atlassian-mcp-server'],
  context7: ['io.github.upstash/context7'],
  jira: ['com.atlassian/atlassian-mcp-server'],
  playwright: ['io.github.microsoft/playwright-mcp'],
  sentry: ['io.github.getsentry/sentry-mcp'],
  terraform: ['io.github.hashicorp/terraform-mcp-server'],
};

export const namespaceOf = (name: string): string => {
  const slash = name.indexOf('/');
  return slash === -1 ? name : name.slice(0, slash);
};

const GITHUB_ACCOUNT = /^io\.github\.([^.]+)$/i;

/** `com.notion` was published by the owner of `notion.com`. */
const hostOf = (namespace: string): string => namespace.split('.').reverse().join('.').toLowerCase();

/** Who published it, as people know them: `github.com/getsentry` or `notion.com`. */
export function publisherOf(name: string): string {
  const namespace = namespaceOf(name);
  const account = GITHUB_ACCOUNT.exec(namespace)?.[1];
  return account ? `github.com/${account}` : hostOf(namespace);
}

/**
 * The publisher's own name: `getsentry`, `notion` (also of `mcp.figma.com`: `figma`). On a host where
 * anybody gets a name (`shop.vercel.app`) it is the customer's, never the host's.
 */
export function publisherName(name: string): string {
  const namespace = namespaceOf(name);
  const account = GITHUB_ACCOUNT.exec(namespace)?.[1];
  if (account) return account.toLowerCase();
  const host = hostOf(namespace);
  return getDomainWithoutSuffix(host, { allowPrivateDomains: true }) ?? '';
}

export const isOfficial = (name: string): boolean => OFFICIAL_PUBLISHERS.has(namespaceOf(name).toLowerCase());

/** The official servers known for a searched word whose maker is called something else. */
export const officialFor = (word: string): readonly string[] =>
  Object.hasOwn(OFFICIAL_FOR, word) ? OFFICIAL_FOR[word]! : [];

/** Letters and digits only, so that "hugging face" is `huggingface`. */
export const plainWord = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '');
