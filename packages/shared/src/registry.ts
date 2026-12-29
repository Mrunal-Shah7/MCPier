// The official MCP registry in MCPier (Sprint 10, decisions 12 to 17; decision records D-116 to
// D-120): search results, a server's ways to run it, the variables each needs, prefilling an Add
// server entry, provenance and pinned updates. The gateway fetches; these are its answers.

/** The ways MCPier can run a registry server. */
export const REGISTRY_OPTION_KINDS = ['remote', 'npm', 'pypi'] as const;
export type RegistryOptionKind = (typeof REGISTRY_OPTION_KINDS)[number];

/** Where a variable goes in the server entry. */
export type RegistryVariableLocation = 'env' | 'header' | 'argument' | 'url';

/** One value the user may (or must) give before adding a server. */
export interface RegistryVariable {
  /** Unique within an option (`env:API_KEY`, `header:Authorization`, `arg:2`, `url:project`; a template part adds `.<name>`). */
  id: string;
  location: RegistryVariableLocation;
  /** The env variable or header name, the argument's flag or hint, or the URL variable. */
  key: string;
  description?: string;
  required: boolean;
  secret: boolean;
  default?: string;
  /** The fixed text before the value in an env variable or header (`Bearer ` of `Bearer {token}`). */
  prefix?: string;
  choices?: string[];
}

export interface RegistryOption {
  kind: RegistryOptionKind;
  /** Usable here: false when its runtime (uvx, npx) is not found. */
  available: boolean;
  /** Why it cannot be used here, with what to do. */
  unavailable?: string;
  /** The package name (npm, PyPI) or the URL (remote). */
  identifier: string;
  /** The pinned version (the package's own, or the server's for a remote). */
  version: string;
  transport: 'stdio' | 'http';
  variables: RegistryVariable[];
  /** What it will run or connect to, with placeholders for values not given yet. */
  preview: string;
}

/** A way to run a server that MCPier does not offer, and why. */
export interface RegistryHiddenOption {
  kind: string;
  reason: string;
}

export type RegistryStatus = 'active' | 'deprecated' | 'deleted';

export interface RegistryResult {
  /** The registry name, `<namespace>/<name>`. */
  name: string;
  /** The publisher's namespace (before the slash), shown set apart. */
  namespace: string;
  /** Who published it, which the registry checks: `github.com/getsentry` or `notion.com`. */
  publisher: string;
  /** The publisher is known to be the product's maker (a list in MCPier). */
  official?: boolean;
  title?: string;
  description?: string;
  version: string;
  status: RegistryStatus;
  statusMessage?: string;
  /** The ways MCPier can run it (empty for a hidden result). */
  kinds: RegistryOptionKind[];
  /** Why it is hidden (no way MCPier can run it). */
  hidden?: string;
  /** The registry entry names an icon: the gateway serves it at `REGISTRY_API_PATHS.icon`. */
  icon?: boolean;
  /** When this version was last updated in the registry (ISO time). */
  updatedAt?: string;
}

export interface RegistrySearchResponse {
  /** Recently updated servers, newest first (an empty search with `recent=1`). */
  recent?: boolean;
  results: RegistryResult[];
  /** Results MCPier cannot run, shown only on request (disabled, with their reason). */
  hidden: RegistryResult[];
  nextCursor?: string;
}

export interface RegistryServerResponse {
  server: RegistryResult;
  websiteUrl?: string;
  repositoryUrl?: string;
  /** Remote first, then npm, then PyPI. */
  options: RegistryOption[];
  hiddenOptions: RegistryHiddenOption[];
}

export interface RegistryVersion {
  version: string;
  status: RegistryStatus;
  isLatest: boolean;
  publishedAt?: string;
}

export interface RegistryVersionsResponse {
  name: string;
  versions: RegistryVersion[];
}

/** Where a server came from: written only by the registry flow (decision 16). */
export interface RegistryProvenance {
  name: string;
  version: string;
  option: RegistryOptionKind;
}

export interface RegistryPrefillRequest {
  name: string;
  version?: string;
  option?: RegistryOptionKind;
  /** The server name to use (default: a slug from the registry name's last part, with a suffix). */
  as?: string;
  /** Values by variable id or key (CLI). Secret variables take only `secret:<name>`. */
  values?: Record<string, string>;
}

export interface RegistryPrefillResponse {
  /** The entry as config.json would hold it, values filled in (defaults, given values). */
  entry: Record<string, unknown>;
  option: RegistryOption;
  registry: RegistryProvenance;
  /** "Registry servers are published by their authors…" and what will run or connect. */
  notice: string;
  /** Required variables still without a value, by id. */
  missing: string[];
}

export interface RegistryUpdateState {
  server: string;
  registry: RegistryProvenance;
  latest?: string;
  /** A newer version is published. */
  available: boolean;
  status?: RegistryStatus;
  /** Deprecated (with the registry's message), or gone from the registry. */
  note?: string;
}

export interface RegistryUpdatesResponse {
  enabled: boolean;
  checkedAt?: string;
  servers: RegistryUpdateState[];
}

export interface RegistryUpdatePlan {
  server: string;
  from: string;
  to: string;
  /** What runs or is connected to now, and after. */
  before: string;
  after: string;
  /** Variables the new version adds or no longer has. */
  added: RegistryVariable[];
  removed: RegistryVariable[];
  /** Required variables (new or not) still without a value: values must be given to confirm. */
  required: string[];
  /** The variables to ask for: the new ones, and any required one still empty. */
  inputs: RegistryVariable[];
}

export interface RegistryUpdateRequest {
  to?: string;
  /** Values for added variables, by id. Secret ones take only `secret:<name>`. */
  values?: Record<string, string>;
}

export const REGISTRY_NOTICE = "Registry servers are published by their authors. MCPier doesn't review them.";

export const REGISTRY_API_PATHS = {
  search: '/api/registry/search',
  /** A registry server's icon, fetched and served by the gateway (`?name=&version=&theme=&website=1`). */
  icon: '/api/registry/icon',
  server: '/api/registry/server',
  versions: '/api/registry/versions',
  prefill: '/api/registry/prefill',
  updates: '/api/registry/updates',
  checkUpdates: '/api/registry/updates/check',
  updatePlan: (server: string) => `/api/servers/${encodeURIComponent(server)}/update/plan`,
  update: (server: string) => `/api/servers/${encodeURIComponent(server)}/update`,
} as const;
