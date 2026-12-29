// From a registry `server.json` to the ways MCPier can run it (Sprint 10, decision 13; decision
// record D-117): npm packages with `npx -y <package>@<version>`, PyPI packages with
// `uvx <package>@<version>` (uv's exact-version form; it assumes the command has the package's
// name, as the registry does), and remote servers over Streamable HTTP. Everything else (Docker
// images, NuGet, MCPB bundles, the older SSE transport, packages that run their own web server) is
// hidden with its reason. Variables come from environment variables, package and runtime
// arguments, headers and URL templates.
import {
  REGISTRY_NOTICE,
  type RegistryHiddenOption,
  type RegistryOption,
  type RegistryOptionKind,
  type RegistryResult,
  type RegistryStatus,
  type RegistryVariable,
} from '@mcpier/shared';

import { isOfficial, namespaceOf, publisherOf } from './publishers.js';

const OFFICIAL = 'io.modelcontextprotocol.registry/official';

export interface RegistryInput {
  name?: string;
  description?: string;
  value?: string;
  default?: string;
  isRequired?: boolean;
  isSecret?: boolean;
  choices?: string[] | null;
  variables?: Record<string, RegistryInput>;
  type?: string;
  valueHint?: string;
}

export interface RegistryPackage {
  registryType?: string;
  identifier?: string;
  version?: string;
  runtimeHint?: string;
  transport?: { type?: string };
  runtimeArguments?: RegistryInput[] | null;
  packageArguments?: RegistryInput[] | null;
  environmentVariables?: RegistryInput[] | null;
}

export interface RegistryRemote {
  type?: string;
  url?: string;
  headers?: RegistryInput[] | null;
  variables?: Record<string, RegistryInput>;
}

export interface RegistryServerJson {
  name: string;
  title?: string;
  description?: string;
  version: string;
  websiteUrl?: string;
  repository?: { url?: string };
  /** The server's icons (`src` is `https:` or a `data:` URI), as in `serverInfo.icons`. */
  icons?: { src?: string; mimeType?: string; sizes?: string[]; theme?: string }[] | null;
  packages?: RegistryPackage[] | null;
  remotes?: RegistryRemote[] | null;
}

/** One row of the registry's list and version answers. */
export interface RegistryEntry {
  server: RegistryServerJson;
  _meta?: Record<
    string,
    {
      status?: RegistryStatus;
      statusMessage?: string;
      isLatest?: boolean;
      publishedAt?: string;
      updatedAt?: string;
    }
  >;
}

export function officialMeta(entry: RegistryEntry) {
  return entry._meta?.[OFFICIAL] ?? {};
}

/** What a runtime check answers: where the command is, or undefined. */
export type RuntimeFinder = (command: 'npx' | 'uvx') => string | undefined;

/** A slot of the entry and how its value is made: a template with `{var}` parts, or one value. */
interface Slot {
  location: RegistryVariable['location'];
  key: string;
  /** For arguments: the flag before the value (`--port`), if named. */
  flag?: string;
  /** A fixed value or template (`Bearer {token}`); undefined when the slot is itself a variable. */
  template?: string;
  input: RegistryInput;
  id: string;
}

const PLACEHOLDER = /\{([A-Za-z0-9_.-]+)\}/g;

function variablesOf(slot: Slot): RegistryVariable[] {
  const base = { location: slot.location, key: slot.key };
  if (slot.template === undefined) {
    return [
      {
        ...base,
        id: slot.id,
        ...(slot.input.description ? { description: slot.input.description } : {}),
        required: slot.input.isRequired === true,
        secret: slot.input.isSecret === true,
        ...(slot.input.default !== undefined ? { default: slot.input.default } : {}),
        ...(slot.input.choices?.length ? { choices: slot.input.choices } : {}),
      },
    ];
  }
  const out: RegistryVariable[] = [];
  const first = slot.template.search(/\{[A-Za-z0-9_.-]+\}/);
  const prefix = first > 0 && slot.location !== 'url' ? slot.template.slice(0, first) : undefined;
  for (const match of slot.template.matchAll(PLACEHOLDER)) {
    const name = match[1]!;
    const part = slot.input.variables?.[name] ?? {};
    out.push({
      ...base,
      id: `${slot.id}.${name}`,
      description: part.description ?? slot.input.description ?? `${name} in ${slot.key}`,
      // A URL cannot work with a part missing: a URL variable without a default is required.
      required:
        part.isRequired === true ||
        (part.default === undefined && (slot.input.isRequired === true || slot.location === 'url')),
      secret: part.isSecret === true || slot.input.isSecret === true,
      ...(part.default !== undefined ? { default: part.default } : {}),
      ...(prefix && out.length === 0 ? { prefix } : {}),
      ...(part.choices?.length ? { choices: part.choices } : {}),
    });
  }
  return out;
}

/** The value of a slot from the values given (by id), defaults, or a placeholder. */
function slotValue(slot: Slot, values: Record<string, string>, placeholders: boolean): string | undefined {
  if (slot.template === undefined) {
    const given = values[slot.id] ?? slot.input.default;
    if (given !== undefined && given !== '') return given;
    return placeholders && slot.input.isRequired === true ? `<${slot.key}>` : undefined;
  }
  // `Bearer {token}` without a token is not a value: sending "Bearer " would only be refused.
  if (!placeholders) {
    const names = [...slot.template.matchAll(PLACEHOLDER)].map((match) => match[1]!);
    const given = names.some((name) => values[`${slot.id}.${name}`] || slot.input.variables?.[name]?.default);
    if (names.length > 0 && !given) return undefined;
  }
  return slot.template.replace(PLACEHOLDER, (_whole, name: string) => {
    const given = values[`${slot.id}.${name}`] ?? slot.input.variables?.[name]?.default;
    return given !== undefined && given !== '' ? given : placeholders ? `{${name}}` : '';
  });
}

function argumentSlots(list: RegistryInput[] | null | undefined, prefix: string): Slot[] {
  return (list ?? []).map((input, index) => {
    const named = input.type === 'named';
    const key = named
      ? (input.name ?? `argument ${index + 1}`)
      : (input.valueHint ?? input.name ?? `argument ${index + 1}`);
    return {
      location: 'argument',
      key,
      ...(named && input.name ? { flag: input.name } : {}),
      ...(input.value !== undefined ? { template: input.value } : {}),
      input,
      id: `${prefix}:${index}`,
    };
  });
}

function keyValueSlots(list: RegistryInput[] | null | undefined, location: 'env' | 'header'): Slot[] {
  return (list ?? [])
    .filter((input) => typeof input.name === 'string' && input.name.length > 0)
    .map((input) => ({
      location,
      key: input.name!,
      ...(input.value !== undefined ? { template: input.value } : {}),
      input,
      id: `${location}:${input.name}`,
    }));
}

/** A built option: its slots, so values can be placed (and read back for an update). */
export interface BuiltOption {
  option: RegistryOption;
  slots: Slot[];
  /** The command or URL parts the slots go into. */
  shape:
    | { kind: 'stdio'; command: string; before: Slot[]; spec: string; after: Slot[] }
    | { kind: 'http'; url: Slot };
}

/** Tests replace what a package runs (a local fixture instead of a real package). */
export type CommandFor = (
  kind: 'npm' | 'pypi',
  identifier: string,
  version: string,
) => { command: string; spec: string; before?: string[]; after?: string[] } | undefined;

function packageOption(
  pkg: RegistryPackage,
  kind: 'npm' | 'pypi',
  runtime: RuntimeFinder,
  commandFor?: CommandFor,
): BuiltOption {
  const identifier = pkg.identifier!;
  const version = pkg.version!;
  const custom = commandFor?.(kind, identifier, version);
  const command = custom?.command ?? (kind === 'npm' ? 'npx' : 'uvx');
  const spec = custom?.spec ?? `${identifier}@${version}`;
  const before = argumentSlots(pkg.runtimeArguments, 'runtime');
  const fixed = (custom?.before ?? (kind === 'npm' ? ['-y'] : [])).map((value, index): Slot => ({
    location: 'argument',
    key: value,
    template: value,
    input: {},
    id: `fixed:${index}`,
  }));
  const after = [
    ...(custom?.after ?? []).map((value, index): Slot => ({
      location: 'argument',
      key: value,
      template: value,
      input: {},
      id: `fixed-after:${index}`,
    })),
    ...argumentSlots(pkg.packageArguments, 'arg'),
  ];
  const env = keyValueSlots(pkg.environmentVariables, 'env');
  const slots = [...before, ...after.filter((slot) => !slot.id.startsWith('fixed')), ...env];
  const needed = kind === 'npm' ? 'npx' : 'uvx';
  const found = custom ? custom.command : runtime(needed);
  const option: RegistryOption = {
    kind,
    available: found !== undefined,
    ...(found === undefined
      ? {
          unavailable:
            kind === 'pypi'
              ? 'uvx was not found. Install uv (it provides uvx), or add its folder in Settings → extra PATH entries; "mcpier doctor" shows the fix.'
              : 'npx was not found. Install Node.js, or add its folder in Settings → extra PATH entries; "mcpier doctor" shows the fix.',
        }
      : {}),
    identifier,
    version,
    transport: 'stdio',
    variables: slots.flatMap(variablesOf),
    preview: '',
  };
  const built: BuiltOption = {
    option,
    slots,
    shape: { kind: 'stdio', command, before: [...fixed, ...before], spec, after },
  };
  option.preview = describeOption(built, {});
  return built;
}

function remoteOption(remote: RegistryRemote, version: string): BuiltOption {
  const url: Slot = {
    location: 'url',
    key: 'url',
    template: remote.url!,
    input: { variables: remote.variables ?? {} },
    id: 'url',
  };
  const headers = keyValueSlots(remote.headers, 'header');
  const slots = [url, ...headers];
  const option: RegistryOption = {
    kind: 'remote',
    available: true,
    identifier: remote.url!,
    version,
    transport: 'http',
    variables: slots.flatMap(variablesOf),
    preview: '',
  };
  const built: BuiltOption = { option, slots, shape: { kind: 'http', url } };
  option.preview = describeOption(built, {});
  return built;
}

const quote = (part: string) => (/[\s"]/.test(part) ? `"${part.replace(/"/g, '\\"')}"` : part);

/** What runs or is connected to, with placeholders for missing values. */
export function describeOption(built: BuiltOption, values: Record<string, string>): string {
  const entry = buildEntry(built, values, true);
  return entry.transport === 'http'
    ? String(entry.url)
    : [String(entry.command), ...(entry.args as string[])].map(quote).join(' ');
}

function argsOf(slots: Slot[], values: Record<string, string>, placeholders: boolean): string[] {
  const out: string[] = [];
  for (const slot of slots) {
    const value = slotValue(slot, values, placeholders);
    if (value === undefined || value === '') continue;
    if (slot.flag) out.push(slot.flag, value);
    else out.push(value);
  }
  return out;
}

/** The server entry's transport fields, values filled in. */
export function buildEntry(
  built: BuiltOption,
  values: Record<string, string>,
  placeholders = false,
): Record<string, unknown> {
  if (built.shape.kind === 'http') {
    const headers: Record<string, string> = {};
    for (const slot of built.slots.filter((entry) => entry.location === 'header')) {
      const value = slotValue(slot, values, false);
      if (value !== undefined && value.trim() !== '') headers[slot.key] = value;
    }
    return { transport: 'http', url: slotValue(built.shape.url, values, placeholders) ?? '', headers };
  }
  const env: Record<string, string> = {};
  for (const slot of built.slots.filter((entry) => entry.location === 'env')) {
    const value = slotValue(slot, values, false);
    if (value !== undefined && value !== '') env[slot.key] = value;
  }
  const { command, before, spec, after } = built.shape;
  return {
    transport: 'stdio',
    command,
    args: [...argsOf(before, values, placeholders), spec, ...argsOf(after, values, placeholders)],
    env,
  };
}

/** Values of an entry built from this option, read back by id (for an update). */
export function valuesFromEntry(built: BuiltOption, entry: Record<string, unknown>): Record<string, string> {
  const values: Record<string, string> = {};
  const fromTemplate = (slot: Slot, actual: string | undefined) => {
    if (actual === undefined) return;
    if (slot.template === undefined) {
      values[slot.id] = actual;
      return;
    }
    const names: string[] = [];
    const pattern = slot.template
      .split(PLACEHOLDER)
      .map((part, index) => {
        if (index % 2 === 1) {
          names.push(part);
          return '(.*?)';
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('');
    const match = new RegExp(`^${pattern}$`).exec(actual);
    if (match) names.forEach((name, index) => (values[`${slot.id}.${name}`] = match[index + 1]!));
  };
  const env = (entry.env ?? {}) as Record<string, string>;
  const headers = (entry.headers ?? {}) as Record<string, string>;
  for (const slot of built.slots) {
    if (slot.location === 'env') fromTemplate(slot, env[slot.key]);
    if (slot.location === 'header') fromTemplate(slot, headers[slot.key]);
  }
  if (built.shape.kind === 'http')
    fromTemplate(built.shape.url, typeof entry.url === 'string' ? entry.url : undefined);
  else {
    // Arguments: lay the option's arguments over the entry's, by position, around the package.
    const args = Array.isArray(entry.args) ? (entry.args as string[]) : [];
    const specIndex = args.indexOf((built.shape as { spec: string }).spec);
    const take = (slots: Slot[], list: string[]) => {
      let i = 0;
      for (const slot of slots) {
        if (slot.flag) {
          const flagAt = list.indexOf(slot.flag, i);
          if (flagAt === -1) continue;
          fromTemplate(slot, list[flagAt + 1]);
          i = flagAt + 2;
        } else {
          fromTemplate(slot, list[i]);
          i++;
        }
      }
    };
    if (specIndex !== -1) {
      take(built.shape.before, args.slice(0, specIndex));
      take(built.shape.after, args.slice(specIndex + 1));
    }
  }
  return values;
}

const HIDDEN_REASONS: Record<string, string> = {
  oci: 'Runs in Docker, which MCPier does not run',
  nuget: 'A .NET (NuGet) package, which MCPier does not install',
  mcpb: 'An MCPB bundle, which MCPier does not install',
};

/** The ways MCPier can run a server (remote first, then npm, then PyPI), and the ones it cannot. */
export function optionsOf(
  server: RegistryServerJson,
  runtime: RuntimeFinder,
  commandFor?: CommandFor,
): { options: BuiltOption[]; hidden: RegistryHiddenOption[] } {
  const options: BuiltOption[] = [];
  const hidden: RegistryHiddenOption[] = [];
  for (const remote of server.remotes ?? []) {
    if (!remote.url) continue;
    if (remote.type === 'streamable-http') {
      if (!options.some((option) => option.option.kind === 'remote'))
        options.push(remoteOption(remote, server.version));
    } else
      hidden.push({
        kind: 'remote',
        reason: `Uses the older ${remote.type === 'sse' ? 'SSE' : String(remote.type)} transport, which MCPier does not support`,
      });
  }
  for (const kind of ['npm', 'pypi'] as const) {
    const pkg = (server.packages ?? []).find(
      (entry) => entry.registryType === kind && entry.identifier && entry.version,
    );
    if (!pkg) continue;
    if ((pkg.transport?.type ?? 'stdio') !== 'stdio') {
      hidden.push({ kind, reason: 'Runs as a local web server, which MCPier does not start' });
      continue;
    }
    options.push(packageOption(pkg, kind, runtime, commandFor));
  }
  for (const pkg of server.packages ?? []) {
    const type = pkg.registryType ?? 'unknown';
    if (type === 'npm' || type === 'pypi') continue;
    hidden.push({
      kind: type,
      reason: HIDDEN_REASONS[type] ?? `A ${type} package, which MCPier does not install`,
    });
  }
  return { options, hidden };
}

/** A search row or details header. */
/** The entry's icons MCPier may fetch: `https:` URLs and `data:` URIs, with a known theme or none. */
export function registryIcons(server: RegistryServerJson): {
  src: string;
  mimeType?: string;
  sizes?: string[];
  theme?: 'light' | 'dark';
}[] {
  if (!Array.isArray(server.icons)) return [];
  return server.icons.flatMap((icon) => {
    if (!icon || typeof icon.src !== 'string') return [];
    const src = icon.src.trim();
    if (!/^(https:\/\/|data:image\/)/i.test(src)) return [];
    return [
      {
        src,
        ...(typeof icon.mimeType === 'string' ? { mimeType: icon.mimeType } : {}),
        ...(Array.isArray(icon.sizes)
          ? { sizes: icon.sizes.filter((size) => typeof size === 'string') }
          : {}),
        ...(icon.theme === 'light' || icon.theme === 'dark' ? { theme: icon.theme } : {}),
      },
    ];
  });
}

export function resultOf(
  entry: RegistryEntry,
  kinds: RegistryOptionKind[],
  hidden: RegistryHiddenOption[],
): RegistryResult {
  const meta = officialMeta(entry);
  const server = entry.server;
  return {
    name: server.name,
    namespace: namespaceOf(server.name),
    publisher: publisherOf(server.name),
    ...(isOfficial(server.name) ? { official: true } : {}),
    ...(server.title ? { title: server.title } : {}),
    ...(server.description ? { description: server.description } : {}),
    version: server.version,
    status: meta.status ?? 'active',
    ...(meta.statusMessage ? { statusMessage: meta.statusMessage } : {}),
    ...(registryIcons(server).length > 0 ? { icon: true } : {}),
    ...((meta.updatedAt ?? meta.publishedAt) ? { updatedAt: meta.updatedAt ?? meta.publishedAt } : {}),
    kinds,
    ...(kinds.length === 0
      ? {
          hidden:
            [...new Set(hidden.map((option) => option.reason))].join('; ') ||
            'No way to run it that MCPier supports',
        }
      : {}),
  };
}

/** The notice above Save (decision 15). */
export function noticeFor(built: BuiltOption, values: Record<string, string>): string {
  const target = describeOption(built, values);
  return built.shape.kind === 'http'
    ? `${REGISTRY_NOTICE} This will connect to: ${target}`
    : `${REGISTRY_NOTICE} This will run: ${target}`;
}
