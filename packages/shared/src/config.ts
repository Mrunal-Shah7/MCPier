import { OwnSkillsSchema } from './own-skills.js';
import { SkillSwitchesSchema } from './skills.js';
import { z } from 'zod';
import { CODE_MODE_EXPOSURES } from './code-mode.js';
import { ApprovalSettingsSchema } from './approvals.js';
import { FirewallSettingsSchema } from './firewall.js';
import { AppsSettingsSchema } from './apps.js';
import { MetaDescriptionsSchema } from './meta-texts.js';
import { parseSecretRef, type SecretRefContext } from './secrets.js';
import { slugProblem } from './slug.js';

// Every object schema here is a `looseObject`: unknown keys pass through parsing untouched,
// so a field added by hand (or by a newer build) survives a load-and-save by this build.
// Nested object defaults use `.prefault({})` so the inner field defaults are applied.

export const DEFAULT_PORT = 47800;
export const DEFAULT_TIMEOUT_MS = 60_000;
export const DEFAULT_STARTUP_TIMEOUT_MS = 90_000;

/** How MCPier negotiates the protocol version with an upstream server. */
export const PROTOCOL_MODES = ['auto', 'legacy', 'modern'] as const;
export type ProtocolMode = (typeof PROTOCOL_MODES)[number];

const slug = z.string().superRefine((value, ctx) => {
  const problem = slugProblem(value);
  if (problem) ctx.addIssue({ code: 'custom', message: problem });
});

/** A plain string, or a well-formed secret reference (see `parseSecretRef` for the forms). */
const plainOrSecretRef = (context: SecretRefContext) =>
  z.string().superRefine((value, ctx) => {
    const parsed = parseSecretRef(value, context);
    if (parsed.kind === 'malformed') {
      ctx.addIssue({
        code: 'custom',
        message: `is a malformed secret reference: the name after "secret:" ${parsed.problem}`,
      });
    }
  });

const stringMap = (context: SecretRefContext) =>
  z.record(z.string().min(1, { error: 'keys must not be empty' }), plainOrSecretRef(context));

const searchWeight = z
  .number({ error: 'must be a number' })
  .min(0, { error: 'must be between 0 and 100' })
  .max(100, { error: 'must be between 0 and 100' });

/**
 * Field weights for the tool search index. Tool name and title rank highest, then the
 * description, then parameter names and the server's own name and description.
 */
export const SearchWeightsSchema = z.looseObject({
  name: searchWeight.default(3),
  title: searchWeight.default(3),
  description: searchWeight.default(2),
  parameterNames: searchWeight.default(1),
  serverName: searchWeight.default(1),
  serverDescription: searchWeight.default(1),
});

/** The dashboard theme choices (`settings.theme`). */
export const THEME_CHOICES = ['system', 'light', 'dark'] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

/** How the dashboard's Servers page shows the servers (`settings.serversView`). */
export const SERVERS_VIEWS = ['list', 'grid'] as const;
export type ServersView = (typeof SERVERS_VIEWS)[number];

export const SettingsSchema = z.looseObject({
  port: z
    .int({ error: 'must be a whole number' })
    .min(1024, { error: 'must be between 1024 and 65535' })
    .max(65535, { error: 'must be between 1024 and 65535' })
    .default(DEFAULT_PORT),
  /** Extra folders added to PATH for spawned servers. */
  extraPath: z.array(z.string().min(1, { error: 'must not be empty' })).default([]),
  /** Text output above this size is cut by `call_tool`. */
  resultSizeLimitKb: z
    .int({ error: 'must be a whole number' })
    .min(1, { error: 'must be at least 1' })
    .default(100),
  /** Call log retention. */
  logRetentionDays: z
    .int({ error: 'must be a whole number' })
    .min(1, { error: 'must be at least 1' })
    .default(30),
  /** Store full request and response bodies in the call log (false: metadata only). */
  storeCallBodies: z.boolean({ error: 'must be true or false' }).default(true),
  searchWeights: SearchWeightsSchema.prefault({}),
  /** Optional HTTPS URL of MCPier's Client ID Metadata Document (CIMD, v2). */
  cimdUrl: z.url({ protocol: /^https$/, error: 'must be an https:// URL' }).optional(),
  /**
   * Check the npm registry for a newer MCPier once a day (on unless false). Off, no request is
   * ever made (decision record D-091).
   */
  updateCheck: z.boolean({ error: 'must be true or false' }).optional(),
  /**
   * Code mode (Sprint 9, decision records D-101, D-103): which meta-tools clients see, and how many tool
   * calls one script may make. Optional, so existing configs load and save unchanged.
   */
  codeMode: z
    .looseObject({
      exposure: z.enum(CODE_MODE_EXPOSURES, { error: 'must be "classic", "code" or "both"' }).optional(),
      maxToolCalls: z
        .int({ error: 'must be a whole number' })
        .min(1, { error: 'must be between 1 and 500' })
        .max(500, { error: 'must be between 1 and 500' })
        .optional(),
    })
    .optional(),
  /**
   * The owner's own texts for MCPier's tools and instructions, by name. Optional, and only the edited
   * ones; every other text is MCPier's own.
   */
  metaDescriptions: MetaDescriptionsSchema.optional(),
  /** The dashboard's colour theme. Optional; absent means it follows the system. */
  theme: z.enum(THEME_CHOICES, { error: 'must be "system", "light" or "dark"' }).optional(),
  /** The Servers page as a table or a grid of cards. Optional; absent means the table. */
  serversView: z.enum(SERVERS_VIEWS, { error: 'must be "list" or "grid"' }).optional(),
  /** Approval before risky tools: which tool calls wait for the user's OK. Optional; absent means off. */
  approvals: ApprovalSettingsSchema.optional(),
  /**
   * The prompt-injection firewall: whether tool results are scanned for text written to steer the
   * model, and what happens when some is found. Optional; absent means `warn`.
   */
  firewall: FirewallSettingsSchema.optional(),
  /**
   * Cards in the chat (MCP Apps): whether servers' interactive cards pass through to clients that
   * can show them. Optional; absent means on.
   */
  apps: AppsSettingsSchema.optional(),
});

/** File types a local icon may have (the bytes are still checked when it is read). */
export const ICON_FILE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.ico', '.svg'] as const;

/** Why an `icon` value is not usable, or undefined when it is. */
export function iconFieldProblem(value: string): string | undefined {
  if (value === 'none') return undefined;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return 'must be an https:// URL, an absolute path to an image file, or "none"';
    }
    return url.protocol === 'https:' ? undefined : 'must use https:// (or be an absolute path, or "none")';
  }
  const absolute = /^[A-Za-z]:[\\/]/.test(value) || /^\\\\[^\\]+\\[^\\]+/.test(value);
  if (!absolute) return 'must be an https:// URL, an absolute path to an image file, or "none"';
  const lower = value.toLowerCase();
  if (!ICON_FILE_EXTENSIONS.some((extension) => lower.endsWith(extension))) {
    return `must be a ${ICON_FILE_EXTENSIONS.join(', ')} file`;
  }
  return undefined;
}

const iconField = z.string().superRefine((value, ctx) => {
  const problem = iconFieldProblem(value);
  if (problem) ctx.addIssue({ code: 'custom', message: problem });
});

/**
 * Where a server came from (Sprint 10, decision 16): the MCP registry name, the pinned version and
 * the way it runs. Written only by the registry flow; removing it makes the server an ordinary one.
 */
const registryProvenance = z.looseObject({
  name: z.string({ error: 'is required' }).min(1, { error: 'must not be empty' }),
  version: z.string({ error: 'is required' }).min(1, { error: 'must not be empty' }),
  option: z.enum(['npm', 'pypi', 'remote'], { error: 'must be "npm", "pypi" or "remote"' }),
});

/** A whole `secret:<name>` reference; a plain value is refused (client secrets are never stored in config). */
const secretRefOnly = z.string().superRefine((value, ctx) => {
  const parsed = parseSecretRef(value, 'env');
  if (parsed.kind === 'plain') {
    ctx.addIssue({
      code: 'custom',
      message:
        'must be a secret reference ("secret:<name>"), never a plain value. Store the value first with: mcpier secret set <name>',
    });
  } else if (parsed.kind === 'malformed') {
    ctx.addIssue({
      code: 'custom',
      message: `is a malformed secret reference: the name after "secret:" ${parsed.problem}`,
    });
  }
});

export const SCOPE_MAX_LENGTH = 128;
export const SCOPE_MAX_COUNT = 50;

/** Why a scope is not a valid RFC 6749 scope token, or undefined when it is. */
export function scopeProblem(scope: string): string | undefined {
  if (!/^[\x21\x23-\x5B\x5D-\x7E]+$/.test(scope))
    return 'must be one scope: no spaces, quotes or backslashes';
  if (scope.length > SCOPE_MAX_LENGTH) return `must be at most ${SCOPE_MAX_LENGTH} characters`;
  return undefined;
}

/** One OAuth scope token (RFC 6749 §3.3): printable ASCII without spaces, quotes or backslashes. */
const scopeToken = z
  .string()
  .regex(/^[\x21\x23-\x5B\x5D-\x7E]+$/, { error: 'must be one scope: no spaces, quotes or backslashes' })
  .max(SCOPE_MAX_LENGTH, { error: `must be at most ${SCOPE_MAX_LENGTH} characters` });

/**
 * Optional OAuth client settings for an `auth: "oauth"` server. A `clientId` makes MCPier use
 * that client (registered by hand in the provider's console) instead of registering itself.
 */
export const OAuthClientSchema = z
  .looseObject({
    clientId: z.string().min(1, { error: 'must not be empty' }).optional(),
    /** Only as a reference: `secret:<name>`. */
    clientSecret: secretRefOnly.optional(),
    /**
     * When non-empty, exactly these scopes are requested (plus `offline_access` when the
     * authorization server offers it); otherwise the server's own scopes are used.
     */
    scopes: z
      .array(scopeToken)
      .max(SCOPE_MAX_COUNT, { error: `must list at most ${SCOPE_MAX_COUNT} scopes` })
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.clientSecret !== undefined && value.clientId === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['clientSecret'],
        message: 'needs "clientId" too: a client secret belongs to a client ID',
      });
    }
  });

/** The account a server's own credentials make (its env or headers, its own sign-in). */
export const DEFAULT_ACCOUNT = 'default';

/**
 * Another account of the same server: its own values for some env variables (stdio) or headers
 * (http), and its own way of signing in (http): headers, or its own OAuth sign-in. Anything it
 * does not set comes from the server entry. `name` is a slug, unique in the server, and never
 * "default".
 */
export const ServerAccountSchema = z.looseObject({
  name: slug.superRefine((value, ctx) => {
    if (value === DEFAULT_ACCOUNT) {
      ctx.addIssue({
        code: 'custom',
        message: `"${DEFAULT_ACCOUNT}" is the account of the server's own credentials; choose another name`,
      });
    }
  }),
  label: z.string().max(80, { error: 'must be at most 80 characters' }).optional(),
  env: stringMap('env').optional(),
  headers: stringMap('header').optional(),
  /**
   * How this account signs in (http servers only): `"none"` (its headers) or `"oauth"` (its own
   * sign-in). Without it the account signs in the way its server does (change 022).
   */
  auth: z.enum(['none', 'oauth'], { error: 'must be "none" or "oauth"' }).optional(),
  /** OAuth client settings of its own; any field it leaves out comes from an OAuth server's. */
  oauth: OAuthClientSchema.optional(),
});

const serverCommon = {
  registry: registryProvenance.optional(),
  /** More accounts of this server (the entry itself is the "default" account). */
  accounts: z.array(ServerAccountSchema).optional(),
  /** The account calls use when none is named (default: "default"). */
  defaultAccount: slug.optional(),
  name: slug,
  description: z.string().optional(),
  /**
   * The server's logo, overriding what MCPier finds: an `https` URL, an absolute path to a
   * .png, .jpg, .webp, .ico or .svg file, or `"none"` for the letter tile.
   */
  icon: iconField.optional(),
  enabled: z.boolean({ error: 'must be true or false' }).default(true),
  timeoutMs: z
    .int({ error: 'must be a whole number of milliseconds' })
    .min(1, { error: 'must be at least 1' })
    .default(DEFAULT_TIMEOUT_MS),
  disabledTools: z.array(z.string().min(1, { error: 'must not be empty' })).default([]),
  /** False: no notice when this server's tools change (the Changes list still fills). Absent means on. */
  notifyChanges: z.boolean({ error: 'must be true or false' }).optional(),
  /** False: none of this server's skills and instructions are offered to clients. Absent means offered. */
  offerSkills: z.boolean({ error: 'must be true or false' }).optional(),
  /** The skills the owner switched themselves, by name; any other is on unless the firewall found something. */
  skillSwitches: SkillSwitchesSchema.optional(),
  /**
   * Protocol negotiation: `auto` (default) tries what works, `legacy` always uses the 2025
   * `initialize` handshake, `modern` always uses 2026-07-28.
   */
  protocol: z.enum(PROTOCOL_MODES, { error: 'must be "auto", "legacy" or "modern"' }).default('auto'),
  /** How long connecting may take before the start counts as failed (first npx/uvx runs download). */
  startupTimeoutMs: z
    .int({ error: 'must be a whole number of milliseconds' })
    .min(1000, { error: 'must be at least 1000' })
    .default(DEFAULT_STARTUP_TIMEOUT_MS),
};

export const StdioServerSchema = z.looseObject({
  ...serverCommon,
  transport: z.literal('stdio'),
  command: z.string({ error: 'is required' }).min(1, { error: 'must not be empty' }),
  args: z.array(z.string()).default([]),
  env: stringMap('env').default({}),
});

export const HttpServerSchema = z.looseObject({
  ...serverCommon,
  transport: z.literal('http'),
  url: z.url({ protocol: /^https?$/, error: 'must be an http:// or https:// URL' }),
  headers: stringMap('header').default({}),
  auth: z.enum(['none', 'oauth'], { error: 'must be "none" or "oauth"' }).default('none'),
  /** OAuth client settings; used only when `auth` is `"oauth"`. */
  oauth: OAuthClientSchema.optional(),
});

/**
 * Keys of a server entry that MCPier does not use (`oauth.<key>` for the OAuth block), for the
 * JSON editor's "not used by MCPier" warning. They are kept as written.
 */
export function unknownEntryKeys(entry: Record<string, unknown>): string[] {
  const shape = entry.transport === 'http' ? HttpServerSchema.shape : StdioServerSchema.shape;
  const unknown = Object.keys(entry).filter((key) => !(key in shape));
  const oauth = entry.oauth;
  if (entry.transport === 'http' && typeof oauth === 'object' && oauth !== null && !Array.isArray(oauth)) {
    const known = ['clientId', 'clientSecret', 'scopes'];
    for (const key of Object.keys(oauth)) if (!known.includes(key)) unknown.push(`oauth.${key}`);
  }
  // An account's own OAuth block: unknown keys, and the whole block while the account signs in
  // with headers (accounts only; a server's unused block is not listed).
  const accounts = Array.isArray(entry.accounts) ? (entry.accounts as unknown[]) : [];
  if (entry.transport === 'http') {
    accounts.forEach((account, index) => {
      if (typeof account !== 'object' || account === null) return;
      const own = account as Record<string, unknown>;
      const block = own.oauth;
      if (typeof block !== 'object' || block === null || Array.isArray(block)) return;
      const auth = own.auth ?? entry.auth ?? 'none';
      if (auth !== 'oauth') {
        unknown.push(formatConfigPath(['accounts', index, 'oauth']));
        return;
      }
      const known = ['clientId', 'clientSecret', 'scopes'];
      for (const key of Object.keys(block)) {
        if (!known.includes(key)) unknown.push(formatConfigPath(['accounts', index, 'oauth', key]));
      }
    });
  }
  return unknown;
}

/** Account names unique, `defaultAccount` one of them, and values only where the transport uses them. */
function checkAccounts(
  entry: {
    transport: string;
    accounts?: { name: string; env?: unknown; headers?: unknown; auth?: unknown; oauth?: unknown }[];
    defaultAccount?: string;
  },
  ctx: z.RefinementCtx,
): void {
  const seen = new Map<string, number>();
  (entry.accounts ?? []).forEach((account, index) => {
    const earlier = seen.get(account.name);
    if (earlier !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['accounts', index, 'name'],
        message: `duplicates the name of accounts[${earlier}] ("${account.name}"); account names must be unique`,
      });
    } else seen.set(account.name, index);
    if (entry.transport === 'stdio' && account.headers !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['accounts', index, 'headers'],
        message: 'is for http servers; a stdio account sets "env"',
      });
    }
    if (entry.transport === 'stdio' && (account.auth !== undefined || account.oauth !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['accounts', index, account.auth !== undefined ? 'auth' : 'oauth'],
        message: '"auth" and "oauth" are for remote servers',
      });
    }
    if (entry.transport === 'http' && account.env !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['accounts', index, 'env'],
        message: 'is for stdio servers; an http account sets "headers"',
      });
    }
  });
  if (
    entry.defaultAccount !== undefined &&
    entry.defaultAccount !== DEFAULT_ACCOUNT &&
    !seen.has(entry.defaultAccount)
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['defaultAccount'],
      message: `must be "${DEFAULT_ACCOUNT}" or the name of one of the server's accounts`,
    });
  }
}

export const ServerEntrySchema = z
  .discriminatedUnion('transport', [StdioServerSchema, HttpServerSchema], {
    error: 'must be "stdio" or "http"',
  })
  .superRefine(checkAccounts);

export const ConfigSchema = z.looseObject({
  settings: SettingsSchema.prefault({}),
  servers: z
    .array(ServerEntrySchema)
    .default([])
    .superRefine((servers, ctx) => {
      const firstIndex = new Map<string, number>();
      servers.forEach((server, index) => {
        const earlier = firstIndex.get(server.name);
        if (earlier === undefined) {
          firstIndex.set(server.name, index);
        } else {
          ctx.addIssue({
            code: 'custom',
            path: [index, 'name'],
            message: `duplicates the name of servers[${earlier}] ("${server.name}"); server names must be unique`,
          });
        }
      });
    }),
  /**
   * Named profiles (`{ name, description?, servers }`), kept exactly as written. They are read
   * with `resolveProfiles`, which never makes the config invalid: a bad profile, or a server
   * name that does not exist, is reported as a config warning and ignored (decision record D-084).
   */
  profiles: z.unknown().optional(),
  /** The owner's own skills (change 034); their files are in the data directory. */
  skills: OwnSkillsSchema.optional(),
});

export type SearchWeights = z.output<typeof SearchWeightsSchema>;
export type Settings = z.output<typeof SettingsSchema>;
export type StdioServerEntry = z.output<typeof StdioServerSchema>;
export type HttpServerEntry = z.output<typeof HttpServerSchema>;
export type OAuthClientConfig = z.output<typeof OAuthClientSchema>;
export type ServerEntry = z.output<typeof ServerEntrySchema>;
export type ServerAccount = z.output<typeof ServerAccountSchema>;
export type McpierConfig = z.output<typeof ConfigSchema>;
/** The config as written by hand: every defaulted field optional. */
export type McpierConfigInput = z.input<typeof ConfigSchema>;

/** A full config with every default filled in. Written as `config.json` on first run. */
export function defaultConfig(): McpierConfig {
  return ConfigSchema.parse({});
}

export type ConfigValidation = { ok: true; config: McpierConfig } | { ok: false; problems: string[] };

/** Validates already-parsed JSON. Problems are plain-words lines naming their location. */
export function validateConfig(value: unknown): ConfigValidation {
  const result = ConfigSchema.safeParse(value);
  if (result.success) return { ok: true, config: result.data };
  return { ok: false, problems: result.error.issues.map(formatIssue) };
}

/** Formats a path like `servers[1].env["API KEY"]`. */
export function formatConfigPath(path: readonly PropertyKey[]): string {
  let out = '';
  for (const segment of path) {
    if (typeof segment === 'number') out += `[${segment}]`;
    else if (typeof segment === 'string' && /^[A-Za-z_$][\w$]*$/.test(segment))
      out += out ? `.${segment}` : segment;
    else out += `[${JSON.stringify(String(segment))}]`;
  }
  return out;
}

function formatIssue(issue: z.core.$ZodIssue): string {
  const where = issue.path.length > 0 ? formatConfigPath(issue.path) : '(top level)';
  return `${where}: ${issue.message}`;
}
