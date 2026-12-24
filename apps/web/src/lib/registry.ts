// The MCP registry in the dashboard (Sprint 10): the gateway fetches; the dashboard only asks the
// gateway. Search, details, versions, prefilling the Add server form, and update state.
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  proposedSecretName,
  REGISTRY_API_PATHS,
  type RegistryPrefillResponse,
  type RegistrySearchResponse,
  type RegistryServerResponse,
  type RegistryUpdatePlan,
  type RegistryUpdatesResponse,
  type RegistryVersionsResponse,
} from '@mcpier/shared';
import { api } from './api';
import { emptyForm, newRow, rowIsEmpty, type EntryForm, type ValueRow } from './entry-form';

export const registryKeys = {
  search: (query: string, cursor?: string) => ['registry', 'search', query, cursor ?? ''] as const,
  list: (query: string) => ['registry', 'list', query] as const,
  server: (name: string, version: string) => ['registry', 'server', name, version] as const,
  versions: (name: string) => ['registry', 'versions', name] as const,
  updates: ['registry', 'updates'] as const,
};

export const useRegistrySearch = (query: string, cursor?: string) =>
  useQuery({
    queryKey: registryKeys.search(query, cursor),
    queryFn: () =>
      api.get<RegistrySearchResponse>(
        `${REGISTRY_API_PATHS.search}?${new URLSearchParams({ q: query, ...(cursor ? { cursor } : {}) })}`,
      ),
    enabled: query.trim().length === 0 || query.trim().length >= 3,
    retry: false,
  });

/**
 * The From registry list: the search's pages, or recently updated servers while the box is empty.
 * "Load more" asks for the next page with the cursor the last one gave.
 */
export const useRegistryList = (query: string) =>
  useInfiniteQuery({
    queryKey: registryKeys.list(query),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.get<RegistrySearchResponse>(
        `${REGISTRY_API_PATHS.search}?${new URLSearchParams({
          q: query,
          ...(query.trim() ? {} : { recent: '1' }),
          ...(pageParam ? { cursor: pageParam } : {}),
        })}`,
      ),
    getNextPageParam: (last) => last.nextCursor,
    enabled: query.trim().length === 0 || query.trim().length >= 3,
    retry: false,
  });

/** Where the gateway serves a registry server's icon (`website`: its favicon when it names none). */
export function registryIconUrl(
  name: string,
  version: string,
  theme: 'light' | 'dark',
  website = false,
): string {
  return `${REGISTRY_API_PATHS.icon}?${new URLSearchParams({
    name,
    version,
    theme,
    ...(website ? { website: '1' } : {}),
  })}`;
}

export const useRegistryServer = (name: string | undefined, version = 'latest') =>
  useQuery({
    queryKey: registryKeys.server(name ?? '', version),
    queryFn: () =>
      api.get<RegistryServerResponse>(
        `${REGISTRY_API_PATHS.server}?${new URLSearchParams({ name: name!, version })}`,
      ),
    enabled: name !== undefined,
    retry: false,
  });

export const useRegistryVersions = (name: string | undefined) =>
  useQuery({
    queryKey: registryKeys.versions(name ?? ''),
    queryFn: () =>
      api.get<RegistryVersionsResponse>(
        `${REGISTRY_API_PATHS.versions}?${new URLSearchParams({ name: name! })}`,
      ),
    enabled: name !== undefined,
    retry: false,
  });

export const useRegistryUpdates = () =>
  useQuery({
    queryKey: registryKeys.updates,
    queryFn: () => api.get<RegistryUpdatesResponse>(REGISTRY_API_PATHS.updates),
  });

export const prefillFromRegistry = (name: string, version: string, option: string) =>
  api.post<RegistryPrefillResponse>(REGISTRY_API_PATHS.prefill, { name, version, option });

export const planRegistryUpdate = (server: string, to?: string) =>
  api.post<RegistryUpdatePlan>(REGISTRY_API_PATHS.updatePlan(server), to ? { to } : {});

/** What the form needs beyond the entry: provenance, the notice and the required keys. */
export interface RegistryDraft {
  prefill: RegistryPrefillResponse;
  /** env or header keys that must have a value. */
  required: { location: 'env' | 'header'; key: string }[];
}

/** The Add server form, filled in from a prefill: secret variables use the secret picker. */
export function formFromPrefill(prefill: RegistryPrefillResponse): { form: EntryForm; draft: RegistryDraft } {
  const entry = prefill.entry as {
    name: string;
    description?: string;
    transport: 'stdio' | 'http';
    command?: string;
    args?: string[];
    url?: string;
    icon?: string;
    env?: Record<string, string>;
    headers?: Record<string, string>;
  };
  const name = entry.name;
  const rows = (location: 'env' | 'header', map: Record<string, string> = {}): ValueRow[] => {
    const variables = prefill.option.variables.filter((variable) => variable.location === location);
    const keys = [...new Set([...variables.map((variable) => variable.key), ...Object.keys(map)])];
    return keys.map((key) => {
      const mine = variables.filter((variable) => variable.key === key);
      const secret = mine.some((variable) => variable.secret);
      const prefix = mine.find((variable) => variable.prefix)?.prefix;
      return newRow({
        key,
        value: map[key] ?? prefix ?? '',
        ...(prefix ? { prefilled: prefix } : {}),
        ...(mine.length > 0 && !mine.some((variable) => variable.required) ? { optional: true } : {}),
        mode: secret ? 'new-secret' : 'plain',
        secretName: proposedSecretName(name, key),
        modeTouched: true,
      });
    });
  };
  const form: EntryForm = {
    ...emptyForm(),
    name,
    description: entry.description ?? '',
    icon: entry.icon ?? '',
    transport: entry.transport,
    command: entry.command ?? '',
    args: entry.args ?? [],
    url: entry.url ?? '',
    env: entry.transport === 'stdio' ? rows('env', entry.env) : [],
    headers: entry.transport === 'http' ? rows('header', entry.headers) : [],
  };
  const required = prefill.option.variables
    .filter(
      (variable) =>
        variable.required &&
        !variable.default &&
        (variable.location === 'env' || variable.location === 'header'),
    )
    .map((variable) => ({ location: variable.location as 'env' | 'header', key: variable.key }));
  return { form, draft: { prefill, required } };
}

/** The notice above Save, for the command or URL the form holds now. */
export function registryNotice(form: EntryForm, notice: string): string {
  const head = notice.replace(/ This will (run|connect to): .*$/, '');
  const quote = (part: string) => (/[\s"]/.test(part) ? `"${part}"` : part);
  return form.transport === 'http'
    ? `${head} This will connect to: ${form.url.trim()}`
    : `${head} This will run: ${[form.command.trim(), ...form.args.filter(Boolean)].map(quote).join(' ')}`;
}

/** Required registry variables still empty in the form, and URL or argument parts not filled in. */
export function missingRequired(form: EntryForm, draft: RegistryDraft): string[] {
  const placeholders = [
    ...(form.transport === 'http'
      ? [...form.url.matchAll(/\{([^}]+)\}/g)].map((match) => `${match[1]} in the URL`)
      : []),
    ...(form.transport === 'stdio'
      ? form.args
          .filter((arg) => /^<.+>$/.test(arg) || /\{[^}]+\}/.test(arg))
          .map((arg) => `the argument ${arg}`)
      : []),
  ];
  return [...placeholders, ...missingFields(form, draft)];
}

function missingFields(form: EntryForm, draft: RegistryDraft): string[] {
  return draft.required
    .filter(({ location, key }) => {
      const row = (location === 'env' ? form.env : form.headers).find(
        (candidate) => candidate.key.trim() === key,
      );
      if (!row) return true;
      return row.mode === 'existing-secret'
        ? !row.existingSecret
        : row.value.trim() === '' || rowIsEmpty(row);
    })
    .map(({ key }) => key);
}
