import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AUTH_API_PATHS,
  AUTOSTART_API_PATH,
  DASHBOARD_API_PATHS,
  defaultConfig,
  type AutostartResponse,
  type CimdDocumentResponse,
  validateConfig,
  type Settings,
  type SettingsUpdateResponse,
  INSTALL_MODE_LABELS,
  CODE_MODE_LIMITS,
  codeModeSettings,
  type CodeModeExposure,
  firewallSettings,
  type FirewallMode,
  APPROVAL_API_PATHS,
  appsEnabled,
  approvalSettings,
  type ApprovalListResponse,
  type ApprovalMode,
} from '@mcpier/shared';
import { cn } from '@/lib/utils';
import { api, describeError } from '@/lib/api';
import { useUnsavedGuard } from '@/lib/unsaved-guard';
import { UpdateButton } from '@/components/update';
import { useCheckForUpdate, useUpdateStatus } from '@/lib/update';
import { queryKeys, useApprovals, useServers, useSettings, useStatus } from '@/lib/queries';
import { CheckIcon } from 'lucide-react';
import { CopyButton, ErrorMessage, formatTime, LoadingRows } from '@/components/common';
import { InfoTip, KeyValues, PageTitle, Panel, PanelBody, PanelHeader, Segmented } from '@/components/kit';
import { ToneBadge } from '@/components/status-badge';
import { Highlight, HighlightItem } from '@animate-ui/react/primitives/effects/highlight';
import { useSaveTheme, useThemeChoice, type ThemeChoice } from '@/lib/theme';
import { SignedInBrowsers } from '@/components/signed-in-browsers';
import { BackupPanel } from '@/components/backup';
import { MetaTextsPanel } from '@/components/meta-texts';
import { useToast } from '@/components/toaster';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useWords } from '@/lib/system';

/**
 * The client ID metadata document for the saved `cimdUrl` and the gateway's port, to publish
 * at that address (MCPier does not host it).
 */
function CimdDocumentDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const document = useMutation({
    mutationFn: () => api.get<CimdDocumentResponse>(AUTH_API_PATHS.cimdDocument),
  });
  const { mutate } = document;
  useEffect(() => {
    if (open) mutate();
  }, [open, mutate]);
  const text = document.data ? JSON.stringify(document.data.document, null, 2) : '';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Client ID metadata document</DialogTitle>
          <DialogDescription>
            Publish this JSON at the CIMD URL, served over https. Authorization servers that support client ID
            metadata documents read it to learn who MCPier is.
          </DialogDescription>
        </DialogHeader>
        {document.isPending ? <LoadingRows rows={4} label="Loading the document" /> : null}
        {document.error ? <ErrorMessage error={document.error} title="No document yet" /> : null}
        {document.data ? (
          <div className="space-y-2">
            <p className="text-sm">
              Publish at <span className="font-mono text-xs break-all">{document.data.url}</span>
            </p>
            <pre
              className="bg-muted max-h-80 overflow-auto rounded p-3 font-mono text-xs"
              data-testid="cimd-json"
            >
              {text}
            </pre>
            <p className="text-muted-foreground text-xs">
              Its redirect URI, {document.data.redirectUri}, uses the current port. Publish it again if the
              port changes. The CLI prints the same document: mcpier auth cimd-document
            </p>
          </div>
        ) : null}
        <DialogFooter>
          {document.data ? <CopyButton text={text} label="Copy the CIMD document" /> : null}
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const WEIGHT_FIELDS = [
  ['name', 'Tool name'],
  ['title', 'Title'],
  ['description', 'Description'],
  ['parameterNames', 'Parameter names'],
  ['serverName', 'Server name'],
  ['serverDescription', 'Server description'],
] as const;

interface SettingsForm {
  port: string;
  extraPath: string[];
  resultSizeLimitKb: string;
  logRetentionDays: string;
  storeCallBodies: boolean;
  weights: Record<(typeof WEIGHT_FIELDS)[number][0], string>;
  cimdUrl: string;
  /** Code mode (Sprint 9). */
  exposure: CodeModeExposure;
  maxToolCalls: string;
  /** The prompt-injection firewall. */
  firewallMode: FirewallMode;
  trustedServers: string[];
  /** Approval before risky tools; the rest of `approvals` (tool lists, wait) is kept as saved. */
  approvalMode: ApprovalMode;
  approvalsRest: Record<string, unknown>;
  /** Cards in the chat (MCP Apps pass-through). */
  appsEnabled: boolean;
}

function toForm(settings: Settings): SettingsForm {
  return {
    port: String(settings.port),
    extraPath: [...settings.extraPath],
    resultSizeLimitKb: String(settings.resultSizeLimitKb),
    logRetentionDays: String(settings.logRetentionDays),
    storeCallBodies: settings.storeCallBodies,
    weights: Object.fromEntries(
      WEIGHT_FIELDS.map(([key]) => [key, String(settings.searchWeights[key])]),
    ) as SettingsForm['weights'],
    cimdUrl: settings.cimdUrl ?? '',
    exposure: codeModeSettings(settings).exposure,
    maxToolCalls: String(codeModeSettings(settings).maxToolCalls),
    firewallMode: firewallSettings(settings).mode,
    trustedServers: [...firewallSettings(settings).trustedServers],
    approvalMode: approvalSettings(settings).mode,
    approvalsRest: { ...(settings.approvals ?? {}) },
    appsEnabled: appsEnabled(settings),
  };
}

const number = (text: string) => (text.trim() === '' ? Number.NaN : Number(text));

/** What each form field is called on the page, for the unsaved-changes bar. */
const FIELD_LABELS: Record<keyof SettingsForm, string> = {
  port: 'Port',
  extraPath: 'Extra PATH folders',
  resultSizeLimitKb: 'Result size limit (KB)',
  logRetentionDays: 'Log retention (days)',
  storeCallBodies: 'Keep arguments and results',
  weights: 'Search weights',
  cimdUrl: 'Client ID metadata URL',
  exposure: 'Code mode',
  maxToolCalls: 'Tool calls per script',
  firewallMode: 'Firewall',
  trustedServers: 'Trusted servers',
  approvalMode: 'Approvals',
  approvalsRest: 'Approvals',
  appsEnabled: 'Cards in the chat',
};

/** The fields that differ from what is saved, by their labels, each once. */
function changedFields(saved: SettingsForm, form: SettingsForm): string[] {
  const keys = (Object.keys(form) as (keyof SettingsForm)[]).filter(
    (key) => JSON.stringify(saved[key]) !== JSON.stringify(form[key]),
  );
  return [...new Set(keys.map((key) => FIELD_LABELS[key]))];
}

/**
 * The form after the saved settings changed (saved here, or changed by the CLI or another tab): the
 * fields edited here keep their edit, every other field shows what is saved now.
 */
export function rebaseForm(form: SettingsForm, was: SettingsForm, now: SettingsForm): SettingsForm {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return Object.fromEntries(
    (Object.keys(now) as (keyof SettingsForm)[]).map((key) => [
      key,
      same(form[key], was[key]) ? now[key] : form[key],
    ]),
  ) as unknown as SettingsForm;
}

/** The patch the gateway receives: every field, with an empty CIMD URL removed. */
export function settingsPatch(form: SettingsForm): Record<string, unknown> {
  return {
    port: number(form.port),
    extraPath: form.extraPath.map((path) => path.trim()).filter(Boolean),
    resultSizeLimitKb: number(form.resultSizeLimitKb),
    logRetentionDays: number(form.logRetentionDays),
    storeCallBodies: form.storeCallBodies,
    searchWeights: Object.fromEntries(WEIGHT_FIELDS.map(([key]) => [key, number(form.weights[key])])),
    cimdUrl: form.cimdUrl.trim() === '' ? null : form.cimdUrl.trim(),
    codeMode: { exposure: form.exposure, maxToolCalls: number(form.maxToolCalls) },
    firewall: { mode: form.firewallMode, trustedServers: form.trustedServers },
    approvals: { ...form.approvalsRest, mode: form.approvalMode },
    apps: { enabled: form.appsEnabled },
  };
}

/** Problems from the shared schema, keyed by setting name. */
export function settingsProblems(current: Settings, form: SettingsForm): Map<string, string> {
  const patch = settingsPatch(form);
  const merged: Record<string, unknown> = { ...current, ...patch };
  if (patch.cimdUrl === null) delete merged.cimdUrl;
  const result = validateConfig({ ...defaultConfig(), settings: merged });
  const problems = new Map<string, string>();
  if (!result.ok) {
    for (const problem of result.problems) {
      const match = /^settings\.([A-Za-z]+)(?:\.([A-Za-z]+))?(?:\[\d+\])?: (.*)$/.exec(problem);
      if (match) problems.set(match[2] ? `${match[1]}.${match[2]}` : match[1]!, match[3]!);
      else problems.set('_', problem);
    }
  }
  return problems;
}

const THEME_OPTIONS: readonly { value: ThemeChoice; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** The dashboard theme: applied and saved at once, outside the save bar. */
function AppearancePanel() {
  const choice = useThemeChoice();
  const saveTheme = useSaveTheme();
  return (
    <Panel aria-label="Appearance">
      <PanelHeader title="Appearance" />
      <PanelBody className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-muted-foreground text-xs font-semibold">Theme</span>
        <Segmented label="Theme" value={choice} options={THEME_OPTIONS} onChange={saveTheme} />
      </PanelBody>
    </Panel>
  );
}

function NumberField({
  id,
  label,
  value,
  onChange,
  info,
  hint,
  problem,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  info?: string;
  hint?: string;
  problem?: string;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-1.5">
        <Label htmlFor={id} className="text-muted-foreground text-xs font-semibold">
          {label}
        </Label>
        {info ? <InfoTip label={`About ${label}`}>{info}</InfoTip> : null}
      </div>
      <Input
        id={id}
        inputMode="numeric"
        value={value}
        aria-invalid={problem !== undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {problem ? (
        <p className="text-tone-bad-text mt-1 text-xs" role="alert">
          {label} {problem}.
        </p>
      ) : hint ? (
        <p className="text-faint mt-1 text-xs">{hint}</p>
      ) : null}
    </div>
  );
}

const EXPOSURES: [CodeModeExposure, string, string][] = [
  ['classic', 'Classic', 'list_servers, search_tools, call_tool'],
  ['code', 'Code', 'list_servers, search_tools, execute'],
  ['both', 'Both', 'list_servers, search_tools, call_tool and execute'],
];

/** Settings → Code mode: what clients see, and how many calls a script may make (Sprint 9). */
function CodeModePanel({
  form,
  set,
  problem,
}: {
  form: SettingsForm;
  set: (change: Partial<SettingsForm>) => void;
  problem: string | undefined;
}) {
  return (
    <Panel aria-label="Code mode">
      <PanelHeader
        title="Code mode"
        actions={
          <InfoTip label="About code mode">
            execute runs a short script written by the model, which calls the tools of its profile and returns
            only what it needs.
          </InfoTip>
        }
      />
      <PanelBody className="space-y-4">
        <div className="space-y-1.5">
          <span className="text-muted-foreground text-xs font-semibold" id="setting-exposure-label">
            What clients see
          </span>
          <fieldset
            aria-labelledby="setting-exposure-label"
            className="bg-panel-2 m-0 flex w-full max-w-md gap-px overflow-hidden rounded-[9px] border p-[3px]"
          >
            <Highlight
              controlledItems
              value={form.exposure}
              className="bg-card shadow-control inset-0 rounded-md border"
              transition={{ type: 'spring', stiffness: 420, damping: 36 }}
            >
              {EXPOSURES.map(([key, label, tools]) => (
                <HighlightItem key={key} value={key} className="flex-1">
                  <label
                    title={tools}
                    className={cn(
                      'motion-control has-[:focus-visible]:ring-ring/50 block w-full cursor-pointer rounded-md px-3 py-1 text-center text-[12.5px] leading-[21px] font-[520] has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-inset',
                      form.exposure === key
                        ? 'text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <input
                      type="radio"
                      name="setting-exposure"
                      value={key}
                      checked={form.exposure === key}
                      onChange={() => set({ exposure: key })}
                      className="sr-only"
                    />
                    {label}
                  </label>
                </HighlightItem>
              ))}
            </Highlight>
          </fieldset>
          <p className="text-faint m-0 text-xs">
            Clients see {EXPOSURES.find(([key]) => key === form.exposure)?.[2]}. They may need to reconnect to
            see a change.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <NumberField
            id="setting-max-tool-calls"
            label="Tool calls per script"
            value={form.maxToolCalls}
            onChange={(maxToolCalls) => set({ maxToolCalls })}
            problem={problem}
            hint="From 1 to 500."
          />
          <div>
            <span className="text-muted-foreground mb-1.5 block text-xs font-semibold">Fixed limits</span>
            <KeyValues
              rows={[
                ['Time', `${CODE_MODE_LIMITS.timeoutMs / 1000} seconds per script`],
                ['Memory', `${CODE_MODE_LIMITS.memoryBytes / 1024 / 1024} MB`],
                ['In flight', `${CODE_MODE_LIMITS.inFlight} tool calls at once`],
                ['Scripts', `${CODE_MODE_LIMITS.concurrentScripts} at once`],
              ]}
            />
          </div>
        </div>
      </PanelBody>
    </Panel>
  );
}

const APPROVAL_MODE_OPTIONS: [ApprovalMode, string, string][] = [
  ['off', 'Off', 'Every tool runs without asking.'],
  ['destructive', 'Destructive', 'Tools that say they can delete or overwrite data wait for your OK.'],
  ['writes', 'Writes', 'Every tool that does not say it is read-only waits for your OK.'],
  ['all', 'All', 'Every tool call waits for your OK.'],
];

/** Settings → Approvals: which tool calls wait for the user's OK, and what is always approved. */
function ApprovalsPanel({ form, set }: { form: SettingsForm; set: (change: Partial<SettingsForm>) => void }) {
  const approvals = useApprovals();
  const client = useQueryClient();
  const revoke = useMutation({
    mutationFn: ({ tool, profile, account }: { tool: string; profile?: string; account?: string }) =>
      api.delete<ApprovalListResponse>(
        `${APPROVAL_API_PATHS.always}?${new URLSearchParams({ tool, ...(profile ? { profile } : {}), ...(account ? { account } : {}) })}`,
      ),
    onSuccess: (response) => client.setQueryData(queryKeys.approvals, response),
  });
  const always = approvals.data?.always ?? [];
  return (
    <Panel aria-label="Approvals">
      <PanelHeader
        title="Approvals"
        actions={
          <InfoTip label="About approvals">
            A client that supports MCP elicitation asks you in the chat: Approve once, Always approve, or
            Deny. Other clients, and scripts, wait for your answer here in the dashboard.
          </InfoTip>
        }
      />
      <PanelBody className="space-y-4">
        <div className="space-y-1.5">
          <span className="text-muted-foreground text-xs font-semibold" id="setting-approvals-label">
            Ask before running
          </span>
          <fieldset
            aria-labelledby="setting-approvals-label"
            className="bg-panel-2 m-0 flex w-full max-w-md gap-px overflow-hidden rounded-[9px] border p-[3px]"
          >
            <Highlight
              controlledItems
              value={form.approvalMode}
              className="bg-card shadow-control inset-0 rounded-md border"
              transition={{ type: 'spring', stiffness: 420, damping: 36 }}
            >
              {APPROVAL_MODE_OPTIONS.map(([key, label]) => (
                <HighlightItem key={key} value={key} className="flex-1">
                  <label
                    className={cn(
                      'motion-control has-[:focus-visible]:ring-ring/50 block w-full cursor-pointer rounded-md px-3 py-1 text-center text-[12.5px] leading-[21px] font-[520] has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-inset',
                      form.approvalMode === key
                        ? 'text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <input
                      type="radio"
                      name="setting-approvals"
                      value={key}
                      checked={form.approvalMode === key}
                      onChange={() => set({ approvalMode: key })}
                      className="sr-only"
                    />
                    {label}
                  </label>
                </HighlightItem>
              ))}
            </Highlight>
          </fieldset>
          <p className="text-faint m-0 text-xs">
            {APPROVAL_MODE_OPTIONS.find(([key]) => key === form.approvalMode)?.[2]}
          </p>
        </div>
        <div className="space-y-1.5">
          <span className="text-muted-foreground text-xs font-semibold" id="setting-always-label">
            Always approved
          </span>
          {always.length === 0 ? (
            <p className="text-faint m-0 text-xs">
              None. Tools you always approve are listed here until MCPier restarts.
            </p>
          ) : (
            <ul aria-labelledby="setting-always-label" className="m-0 list-none space-y-1 p-0">
              {always.map((entry) => (
                <li
                  key={`${entry.profile ?? ''}:${entry.account ?? ''}:${entry.tool}`}
                  className="flex items-center gap-2"
                >
                  <span
                    className={cn(
                      'min-w-0 flex-1 font-mono text-[12.5px]',
                      entry.account ? 'wrap-anywhere' : 'truncate',
                    )}
                  >
                    {entry.tool.replace('__', ' / ')}
                    {entry.account ? ` (account ${entry.account})` : ''}
                    {entry.profile ? <span className="text-faint"> · {entry.profile}</span> : null}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Stop always approving ${entry.tool}${entry.account ? ` (account ${entry.account})` : ''}`}
                    disabled={revoke.isPending}
                    onClick={() =>
                      revoke.mutate({
                        tool: entry.tool,
                        ...(entry.profile ? { profile: entry.profile } : {}),
                        ...(entry.account ? { account: entry.account } : {}),
                      })
                    }
                  >
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {revoke.error ? <ErrorMessage error={revoke.error} title="Could not revoke" /> : null}
        </div>
      </PanelBody>
    </Panel>
  );
}

const FIREWALL_MODE_OPTIONS: [FirewallMode, string, string][] = [
  ['off', 'Off', 'Tool results reach the model unread.'],
  [
    'warn',
    'Warn',
    'Hidden characters are removed, and a note tells the model the result is data, not instructions.',
  ],
  ['block', 'Block', 'A flagged result is held back; the model gets an error and the call log keeps it.'],
];

/** Settings → Firewall: scan tool results for text written to steer the model. */
function FirewallPanel({ form, set }: { form: SettingsForm; set: (change: Partial<SettingsForm>) => void }) {
  const servers = useServers();
  const names = (servers.data?.servers ?? []).map((server) => server.name);
  // A trusted name whose server is gone stays listed, so saving never drops it silently.
  const listed = [...names, ...form.trustedServers.filter((name) => !names.includes(name))];
  return (
    <Panel aria-label="Firewall">
      <PanelHeader
        title="Firewall"
        actions={
          <InfoTip label="About the firewall">
            MCPier reads every tool result before the model does, looking for hidden characters, attempts to
            override the model's instructions, fake system markers, and requests to hide things from you or
            send data elsewhere. Flagged calls are marked in the call log.
          </InfoTip>
        }
      />
      <PanelBody className="space-y-4">
        <div className="space-y-1.5">
          <span className="text-muted-foreground text-xs font-semibold" id="setting-firewall-label">
            When a result looks like instructions
          </span>
          <fieldset
            aria-labelledby="setting-firewall-label"
            className="bg-panel-2 m-0 flex w-full max-w-md gap-px overflow-hidden rounded-[9px] border p-[3px]"
          >
            <Highlight
              controlledItems
              value={form.firewallMode}
              className="bg-card shadow-control inset-0 rounded-md border"
              transition={{ type: 'spring', stiffness: 420, damping: 36 }}
            >
              {FIREWALL_MODE_OPTIONS.map(([key, label]) => (
                <HighlightItem key={key} value={key} className="flex-1">
                  <label
                    className={cn(
                      'motion-control has-[:focus-visible]:ring-ring/50 block w-full cursor-pointer rounded-md px-3 py-1 text-center text-[12.5px] leading-[21px] font-[520] has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-inset',
                      form.firewallMode === key
                        ? 'text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <input
                      type="radio"
                      name="setting-firewall"
                      value={key}
                      checked={form.firewallMode === key}
                      onChange={() => set({ firewallMode: key })}
                      className="sr-only"
                    />
                    {label}
                  </label>
                </HighlightItem>
              ))}
            </Highlight>
          </fieldset>
          <p className="text-faint m-0 text-xs">
            {FIREWALL_MODE_OPTIONS.find(([key]) => key === form.firewallMode)?.[2]}
          </p>
        </div>
        {form.firewallMode !== 'off' && listed.length > 0 ? (
          <div className="space-y-1.5">
            <span className="text-muted-foreground text-xs font-semibold" id="setting-trusted-label">
              Trusted servers
            </span>
            <p className="text-faint m-0 text-xs">Results from these servers are not scanned.</p>
            <ul
              aria-labelledby="setting-trusted-label"
              className="m-0 flex list-none flex-wrap gap-x-4 gap-y-2 p-0"
            >
              {listed.map((name) => (
                <li key={name} className="flex items-center gap-2">
                  <Checkbox
                    id={`trusted-${name}`}
                    checked={form.trustedServers.includes(name)}
                    onCheckedChange={(checked) =>
                      set({
                        trustedServers:
                          checked === true
                            ? [...form.trustedServers, name]
                            : form.trustedServers.filter((other) => other !== name),
                      })
                    }
                  />
                  <Label htmlFor={`trusted-${name}`} className="font-mono text-[12.5px] font-normal">
                    {name}
                  </Label>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </PanelBody>
    </Panel>
  );
}

/** A weight as a small bar (SVG attributes only), on a scale of 10. */
function WeightBar({ value }: { value: string }) {
  const number = Number(value);
  const width = Number.isFinite(number) ? Math.min(Math.max(number, 0), 10) * 10 : 0;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 8"
      preserveAspectRatio="none"
      className="mt-1.5 block h-1.5 w-full"
    >
      <rect x={0} y={0} width={100} height={8} rx={4} className="fill-panel-3" />
      {width > 0 ? <rect x={0} y={0} width={width} height={8} rx={4} className="fill-brand" /> : null}
    </svg>
  );
}

const SETTINGS_TABS = [
  ['general', 'General'],
  ['tools', 'Tools & search'],
  ['security', 'Security'],
  ['backups', 'Backups'],
  ['system', 'System'],
] as const;
type SettingsTab = (typeof SETTINGS_TABS)[number][0];

/** The tab that shows the field a settings problem is about. */
function problemTab(key: string): SettingsTab {
  if (key.startsWith('codeMode.') || key.startsWith('searchWeights.')) return 'tools';
  if (key === 'cimdUrl' || key.startsWith('approvals') || key.startsWith('firewall')) return 'security';
  return 'general';
}

export function SettingsPage() {
  const settings = useSettings();
  const status = useStatus();
  const client = useQueryClient();
  const { notify } = useToast();
  const [form, setForm] = useState<SettingsForm | undefined>();
  const [showCimd, setShowCimd] = useState(false);
  /** A text for the model is being edited and differs: it has its own Save, but the same question on leaving. */
  const [textChanged, setTextChanged] = useState(false);
  const [search, setSearch] = useSearchParams();
  const tab = SETTINGS_TABS.find(([value]) => value === search.get('tab'))?.[0] ?? 'general';
  /** What was saved when the form was last brought up to date. */
  const base = useRef<SettingsForm | undefined>(undefined);
  /** The whole form as it was sent to be saved. */
  const submitted = useRef<SettingsForm | undefined>(undefined);
  useEffect(() => {
    if (!settings.data) return;
    const now = toForm(settings.data.settings);
    const was = base.current;
    base.current = now;
    setForm((current) => (current && was ? rebaseForm(current, was, now) : now));
  }, [settings.data]);
  useUnsavedGuard(
    textChanged ||
      (form !== undefined &&
        settings.data !== undefined &&
        changedFields(toForm(settings.data.settings), form).length > 0),
  );
  const save = useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      api.patch<SettingsUpdateResponse>(DASHBOARD_API_PATHS.settings, patch),
    onSuccess: (response) => {
      // The form follows from the settings: what was just saved is no longer an edit, the rest stays.
      if (submitted.current) base.current = submitted.current;
      submitted.current = undefined;
      client.setQueryData(queryKeys.settings, { settings: response.settings });
      notify('success', 'Settings saved.', response.notes.join('\n') || undefined);
    },
  });

  if (settings.isPending || !form)
    return settings.error ? (
      <ErrorMessage error={settings.error} title="Cannot load the settings" />
    ) : (
      <LoadingRows label="Loading settings" />
    );
  const problems = settingsProblems(settings.data!.settings, form);
  const set = (change: Partial<SettingsForm>) => setForm({ ...form, ...change });
  const saved = toForm(settings.data!.settings);
  const changed = changedFields(saved, form);
  const restarts = saved.port !== form.port;
  const problemCounts = new Map<SettingsTab, number>();
  for (const key of problems.keys()) {
    const where = problemTab(key);
    problemCounts.set(where, (problemCounts.get(where) ?? 0) + 1);
  }

  return (
    <>
      <PageTitle
        sticky
        title="Settings"
        info="How MCPier itself runs. Most people never need to change these. Saved to config.json and applied at once, except the port."
      />
      <Tabs
        value={tab}
        onValueChange={(value) => setSearch(value === 'general' ? {} : { tab: value }, { replace: true })}
      >
        <TabsList className="mb-2">
          {SETTINGS_TABS.map(([value, label]) => {
            const count = problemCounts.get(value) ?? 0;
            return (
              <TabsTrigger
                key={value}
                value={value}
                aria-label={
                  count > 0 ? `${label}, ${count} ${count === 1 ? 'problem' : 'problems'}` : undefined
                }
              >
                {label}
                {count > 0 ? <span aria-hidden="true" className="bg-tone-bad size-1.5 rounded-full" /> : null}
              </TabsTrigger>
            );
          })}
        </TabsList>
        <form
          id="settings-form"
          className="contents"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (problems.size === 0) {
              submitted.current = form;
              save.mutate(settingsPatch(form));
            } else {
              // A field with a problem may be on another tab: show the first one that has one.
              const first = SETTINGS_TABS.find(([value]) => problemCounts.has(value))?.[0];
              if (first && first !== tab)
                setSearch(first === 'general' ? {} : { tab: first }, { replace: true });
            }
          }}
        >
          <TabsContent
            value="general"
            forceMount
            className="flex w-full max-w-[880px] min-w-0 flex-col gap-4 data-[state=inactive]:hidden"
          >
            <AppearancePanel />
            <Panel aria-label="General">
              <PanelHeader title="General" />
              <PanelBody className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <NumberField
                  id="setting-port"
                  label="Port"
                  value={form.port}
                  onChange={(port) => set({ port })}
                  problem={problems.get('port')}
                  info="Takes effect after MCPier restarts; then update your clients (Connect page)."
                  {...(status.data && settings.data && status.data.port !== settings.data.settings.port
                    ? {
                        // TR-009: MCPIER_PORT (or start --port) wins over this setting.
                        hint: `MCPier is running on port ${status.data.port}, set when it was started (MCPIER_PORT or --port). This setting applies when it is started without one.`,
                      }
                    : {})}
                />
                <NumberField
                  id="setting-result-size"
                  label="Result size limit (KB)"
                  value={form.resultSizeLimitKb}
                  onChange={(resultSizeLimitKb) => set({ resultSizeLimitKb })}
                  problem={problems.get('resultSizeLimitKb')}
                  info="Text results above this are cut for the model, with a note."
                />
                <div className="space-y-2 md:col-span-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-muted-foreground text-xs font-semibold">Extra PATH folders</span>
                    <InfoTip label="About extra PATH folders">
                      Added to PATH for stdio servers. Changing them restarts those servers.
                    </InfoTip>
                  </div>
                  {form.extraPath.map((path, index) => (
                    <div key={index} className="flex gap-2">
                      <Input
                        aria-label={`Extra PATH folder ${index + 1}`}
                        className="font-mono"
                        value={path}
                        onChange={(event) =>
                          set({
                            extraPath: form.extraPath.map((other, i) =>
                              i === index ? event.target.value : other,
                            ),
                          })
                        }
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => set({ extraPath: form.extraPath.filter((_, i) => i !== index) })}
                      >
                        Remove
                      </Button>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => set({ extraPath: [...form.extraPath, ''] })}
                  >
                    Add folder
                  </Button>
                </div>
              </PanelBody>
            </Panel>

            <Panel aria-label="Call log settings">
              <PanelHeader title="Call log" />
              <PanelBody className="space-y-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Label htmlFor="setting-bodies">Store call bodies</Label>
                    <InfoTip label="About storing call bodies">
                      Arguments and results of each call, redacted and cut at 64 KB, kept for the retention
                      period. Off: metadata only, for new calls. Images in results are kept as they are, up to
                      2 MB per call.
                    </InfoTip>
                    <span className="flex-1" />
                    <Switch
                      id="setting-bodies"
                      checked={form.storeCallBodies}
                      onCheckedChange={(storeCallBodies) => set({ storeCallBodies })}
                    />
                  </div>
                </div>
                <NumberField
                  id="setting-retention"
                  label="Log retention (days)"
                  value={form.logRetentionDays}
                  onChange={(logRetentionDays) => set({ logRetentionDays })}
                  problem={problems.get('logRetentionDays')}
                  info="Older calls and searches are deleted; lowering it deletes at once. Usage covers this period."
                />
              </PanelBody>
            </Panel>

            <Panel aria-label="Cards in the chat">
              <PanelHeader title="Cards in the chat" />
              <PanelBody>
                <div className="flex items-center gap-2">
                  <Label htmlFor="setting-apps">Show servers' cards in the chat</Label>
                  <InfoTip label="About cards in the chat">
                    Some servers send interactive cards (MCP Apps) with their results. With this on, clients
                    that can show cards (like Claude) get them through MCPier, and the card's own tools are
                    offered to the card only. With it off, MCPier tells servers it cannot show cards, so
                    servers that would ask through a card (like GitHub's pull request and issue forms) act
                    directly. Servers on older connections restart when you change it; clients may need to
                    reconnect.
                  </InfoTip>
                  <span className="flex-1" />
                  <Switch
                    id="setting-apps"
                    checked={form.appsEnabled}
                    onCheckedChange={(appsEnabled) => set({ appsEnabled })}
                  />
                </div>
              </PanelBody>
            </Panel>
          </TabsContent>
          <TabsContent
            value="tools"
            forceMount
            className="flex w-full max-w-[880px] min-w-0 flex-col gap-4 data-[state=inactive]:hidden"
          >
            <CodeModePanel form={form} set={set} problem={problems.get('codeMode.maxToolCalls')} />
            <MetaTextsPanel onDirty={setTextChanged} />
            <Panel aria-label="Search weights">
              <PanelHeader
                title="Search weights"
                info="How much each field counts in search_tools (0 to 100)."
              />
              <PanelBody className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {WEIGHT_FIELDS.map(([key, label]) => (
                  <div key={key}>
                    <NumberField
                      id={`weight-${key}`}
                      label={label}
                      value={form.weights[key]}
                      onChange={(value) => set({ weights: { ...form.weights, [key]: value } })}
                      problem={problems.get(`searchWeights.${key}`)}
                    />
                    <WeightBar value={form.weights[key]} />
                  </div>
                ))}
              </PanelBody>
            </Panel>
          </TabsContent>
          <TabsContent
            value="security"
            forceMount
            className="flex w-full max-w-[880px] min-w-0 flex-col gap-4 data-[state=inactive]:hidden"
          >
            <ApprovalsPanel form={form} set={set} />
            <FirewallPanel form={form} set={set} />
            <SignedInBrowsers />
            <Panel aria-label="CIMD">
              <PanelHeader
                title="CIMD"
                info="An https:// URL where you publish MCPier's client ID metadata document. When it is set, OAuth servers that support such documents use it instead of registering MCPier."
              />
              <PanelBody className="space-y-3">
                <div>
                  <Label
                    htmlFor="setting-cimd"
                    className="text-muted-foreground mb-1.5 block text-xs font-semibold"
                  >
                    Client ID Metadata Document URL (optional)
                  </Label>
                  <Input
                    id="setting-cimd"
                    type="url"
                    form="settings-form"
                    className="font-mono"
                    placeholder="https://…/mcpier-client.json"
                    value={form.cimdUrl}
                    aria-invalid={problems.has('cimdUrl')}
                    onChange={(event) => set({ cimdUrl: event.target.value })}
                  />
                  {problems.get('cimdUrl') ? (
                    <p className="text-tone-bad-text mt-1 text-xs" role="alert">
                      The URL {problems.get('cimdUrl')}.
                    </p>
                  ) : null}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!settings.data?.settings.cimdUrl}
                  onClick={() => setShowCimd(true)}
                >
                  Show CIMD document
                </Button>
                <CimdDocumentDialog open={showCimd} onOpenChange={setShowCimd} />
              </PanelBody>
            </Panel>
          </TabsContent>
          <div className="w-full max-w-[880px]">
            {problems.get('_') ? <p className="text-tone-bad-text text-sm">{problems.get('_')}</p> : null}
            {save.error ? <ErrorMessage error={save.error} title="Could not save the settings" /> : null}
          </div>
        </form>
        <TabsContent
          value="backups"
          className="flex w-full max-w-[880px] min-w-0 flex-col gap-4 data-[state=inactive]:hidden"
        >
          <BackupPanel />
        </TabsContent>
        <TabsContent
          value="system"
          className="flex w-full max-w-[880px] min-w-0 flex-col gap-4 data-[state=inactive]:hidden"
        >
          {status.data ? (
            <Panel aria-label="About this gateway">
              <PanelHeader title="About" />
              <PanelBody className="space-y-3">
                <KeyValues
                  rows={[
                    ['Version', status.data.version],
                    ...(status.data.install
                      ? ([
                          [
                            'Installed',
                            <span>
                              {INSTALL_MODE_LABELS[status.data.install.mode]}{' '}
                              <span className="text-faint font-mono text-xs">{status.data.install.root}</span>
                            </span>,
                          ],
                        ] as [string, React.ReactNode][])
                      : []),
                    ['Data', <span className="font-mono text-xs">{status.data.dataDir}</span>],
                    ['Process ID', String(status.data.pid)],
                    ['Running since', formatTime(status.data.startedAt)],
                    ['Listening on', `127.0.0.1:${status.data.port}`],
                  ]}
                />
                <UpdateSection
                  enabled={settings.data!.settings.updateCheck !== false}
                  onToggle={(updateCheck) => save.mutate({ updateCheck })}
                />
              </PanelBody>
            </Panel>
          ) : null}
          <AutostartSection />
        </TabsContent>
      </Tabs>
      {/* Appears only when something changed, and names it; it stays on screen while you scroll. */}
      {changed.length > 0 ? (
        <div
          role="region"
          aria-label="Unsaved changes"
          className="bg-popover/95 animate-in fade-in-0 slide-in-from-bottom-1 sticky bottom-4 z-10 mt-4 flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 shadow-lg backdrop-blur"
        >
          <p className="m-0 min-w-0 flex-1 text-sm">
            <span className="font-medium">
              {changed.length} unsaved {changed.length === 1 ? 'change' : 'changes'}:
            </span>{' '}
            <span className="text-muted-foreground">{changed.join(', ')}</span>
            {restarts ? (
              <span className="text-faint"> · the new port applies after you restart MCPier</span>
            ) : null}
          </p>
          <Button type="button" variant="ghost" onClick={() => setForm(saved)} disabled={save.isPending}>
            Discard
          </Button>
          <Button
            type="submit"
            form="settings-form"
            disabled={save.isPending || (problemCounts.get(tab) ?? 0) > 0}
          >
            <CheckIcon aria-hidden="true" />
            Save settings
          </Button>
        </div>
      ) : null}
    </>
  );
}

/** The update notice in About: the state, the last check, "Check now" and the setting (D-091). */
function UpdateSection({ enabled, onToggle }: { enabled: boolean; onToggle: (on: boolean) => void }) {
  const update = useUpdateStatus();
  const check = useCheckForUpdate();
  const { notify } = useToast();
  const data = update.data;
  return (
    <div className="space-y-2 border-t pt-3" aria-label="Updates" role="group">
      <div className="flex items-center gap-2">
        <Switch id="setting-update-check" checked={enabled} onCheckedChange={onToggle} />
        <Label htmlFor="setting-update-check">Check for updates daily (MCPier and registry servers)</Label>
      </div>
      {data ? (
        <KeyValues
          rows={[
            [
              'Update',
              !data.enabled ? (
                <span className="text-faint">{data.note ?? 'Off: MCPier makes no request.'}</span>
              ) : data.available ? (
                <span className="space-y-1.5">
                  <span className="block">
                    <b>{data.latest}</b> is available.
                  </span>
                  {data.install?.possible ? (
                    <UpdateButton update={data} />
                  ) : (
                    <>
                      {data.install?.reason ? (
                        <span className="text-faint block text-xs">
                          It cannot be installed from here: {data.install.reason} In a terminal:
                        </span>
                      ) : null}
                      <code className="wrap-anywhere block font-mono text-xs">{data.command}</code>
                    </>
                  )}
                </span>
              ) : data.checkedAt ? (
                'Up to date'
              ) : (
                'Not checked yet'
              ),
            ],
            ['Last checked', data.checkedAt ? formatTime(data.checkedAt) : '—'],
            ...(data.last
              ? [
                  [
                    'Last update',
                    data.last.ok
                      ? `From ${data.last.from} to ${data.last.to}, ${formatTime(data.last.at)}`
                      : `To ${data.last.to} failed, ${formatTime(data.last.at)}: ${data.last.error ?? 'no reason was given'}`,
                  ] as [string, string],
                ]
              : []),
          ]}
        />
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!data?.enabled || check.isPending}
        onClick={() =>
          check.mutate(undefined, {
            onError: (error) => notify('error', describeError(error).message),
          })
        }
      >
        Check now
      </Button>
    </div>
  );
}

/** Read-only: the logon task is created and removed with the CLI. */
function AutostartSection() {
  const words = useWords();
  const autostart = useQuery({
    queryKey: ['autostart'],
    queryFn: () => api.get<AutostartResponse>(AUTOSTART_API_PATH),
  });
  const data = autostart.data;
  const status = data?.status;
  const missing = status?.paths?.filter((path) => !path.exists) ?? [];
  return (
    <Panel aria-label={words.autostartTitle}>
      <PanelHeader
        title={words.autostartTitle}
        actions={
          status ? (
            <ToneBadge tone={status.unknown ? 'off' : status.enabled ? 'ok' : 'off'}>
              {status.unknown ? 'Unknown' : status.enabled ? 'On' : 'Off'}
            </ToneBadge>
          ) : undefined
        }
      />
      <PanelBody className="space-y-2 text-sm">
        {autostart.isPending ? <LoadingRows rows={1} label="Loading the autostart status" /> : null}
        {autostart.error ? (
          <p className="text-muted-foreground m-0">
            The autostart status cannot be checked here. In a terminal:{' '}
            <code className="font-mono">mcpier autostart status</code>
          </p>
        ) : null}
        {status ? (
          <div
            className="space-y-2"
            data-autostart={status.unknown ? 'unknown' : status.enabled ? 'on' : 'off'}
          >
            {status.unknown ? (
              <p className="text-muted-foreground m-0">Could not check it: {status.detail}</p>
            ) : status.enabled ? (
              <p className="m-0">
                {status.service?.lingering
                  ? 'On: MCPier starts with this machine, before anybody signs in'
                  : status.service
                    ? 'On: MCPier runs while you are signed in to this machine'
                    : 'On: MCPier starts, hidden, when you sign in to Windows'}{' '}
                ({words.autostart} <code className="font-mono">{status.taskName}</code>).
              </p>
            ) : (
              <p className="m-0">
                Off: MCPier starts when you run it, or when a client starts the stdio bridge.
              </p>
            )}
            {status.service && !status.service.lingering ? (
              <p className="text-tone-warn-text m-0">
                To keep it running when nobody is signed in:{' '}
                <code className="font-mono">sudo loginctl enable-linger $USER</code>
              </p>
            ) : null}
            {missing.length > 0 ? (
              <p className="text-tone-bad-text m-0">
                The {status.service ? 'service' : 'task'} points at{' '}
                {missing.map((path) => path.path).join(' and ')}, which no longer{' '}
                {missing.length === 1 ? 'exists' : 'exist'}. Run the enable command again.
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">To change it, run in a terminal:</span>
              <code className="bg-panel-2 rounded border px-1.5 py-0.5 font-mono text-xs">
                {status.enabled ? data.commands.disable : data.commands.enable}
              </code>
              <CopyButton
                text={status.enabled ? data.commands.disable : data.commands.enable}
                label="Copy the autostart command"
              />
            </div>
          </div>
        ) : null}
      </PanelBody>
    </Panel>
  );
}
