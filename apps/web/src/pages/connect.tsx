import type { ClientSnippet } from '@mcpier/shared';
import { InfoIcon } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { DEFAULT_PROFILE } from '@mcpier/shared';
import { useConnect } from '@/lib/queries';
import { ProfilePicker } from '@/components/profile-filter';
import { CopyButton, ErrorMessage, LoadingRows } from '@/components/common';
import { InfoTip, Panel, PanelBody } from '@/components/kit';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

/** One client's snippet: where it goes, the text, and Copy. */
function SnippetView({ snippet }: { snippet: ClientSnippet }) {
  return (
    <div
      data-client={snippet.client}
      aria-label={`${snippet.title} snippet`}
      role="group"
      className="space-y-3"
    >
      <p className="text-muted-foreground m-0 text-sm">
        {snippet.configLocations.length > 0 ? (
          <>
            Add this to{' '}
            <code className="text-foreground font-mono text-[12.5px]">{snippet.configLocations[0]}</code>
            {snippet.configLocations.length > 1 ? ' (or one of the places below)' : ''}.{' '}
          </>
        ) : null}
        {snippet.transport === 'stdio' ? 'It uses the stdio bridge.' : 'It connects over HTTP.'}
      </p>
      <pre className="wrap-anywhere bg-panel-2 m-0 rounded-lg border p-3 font-mono text-[11.5px] whitespace-pre-wrap">
        {snippet.snippet}
      </pre>
      <div className="flex flex-wrap items-start gap-3">
        <CopyButton text={snippet.snippet} label={`Copy the ${snippet.title} snippet`} />
        <div className="min-w-0 flex-1 space-y-1">
          {snippet.steps.map((step) => (
            <p key={step} className="text-muted-foreground m-0 text-xs">
              {step}
            </p>
          ))}
          {snippet.configLocations.length > 1 ? (
            <ul className="text-faint wrap-anywhere m-0 list-none p-0 font-mono text-[11px]">
              {snippet.configLocations.map((location) => (
                <li key={location}>{location}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * Manual setup (the Connect page before Sprint 10, now a section of the Clients page): the
 * copy-ready snippets for each client, with this machine's paths and port, and the profile picker.
 */
export function ManualSetupSection({
  selected,
  onSelect,
}: {
  /** The client whose snippet shows (default: the first). */
  selected?: string | undefined;
  onSelect?: (client: string) => void;
} = {}) {
  const [params, setParams] = useSearchParams();
  const profile = params.get('profile') || DEFAULT_PROFILE;
  const connect = useConnect(profile === DEFAULT_PROFILE ? undefined : profile);
  return (
    <section aria-labelledby="manual-setup" className="mt-6">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 id="manual-setup" className="text-[15px] font-semibold">
          Manual setup
        </h2>
        <InfoTip label="About manual setup">
          Paste a snippet into a client yourself, for example for a project-level config or another client.
          With a profile, the client sees only that profile's servers.
        </InfoTip>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <>
            <ProfilePicker
              value={profile}
              onChange={(next) => {
                const updated = new URLSearchParams(params);
                if (next === DEFAULT_PROFILE) updated.delete('profile');
                else updated.set('profile', next);
                setParams(updated, { replace: true });
              }}
            />
          </>
        </div>
      </div>
      {connect.isPending ? (
        <LoadingRows label="Loading snippets" />
      ) : connect.error ? (
        <ErrorMessage error={connect.error} title="Cannot load the snippets" />
      ) : (
        <div className="space-y-4">
          {connect.data.placeholder ? (
            <p
              role="status"
              className="border-tone-info/35 bg-tone-info-soft text-tone-info-text m-0 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-sm"
            >
              <InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>
                <b>Placeholder paths</b> <span>{connect.data.note}</span>
              </span>
            </p>
          ) : null}
          {connect.data.hint ? (
            <p
              role="note"
              className="border-tone-info/35 bg-tone-info-soft text-tone-info-text m-0 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-sm"
            >
              <InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>{connect.data.hint}</span>
            </p>
          ) : null}
          <p className="m-0 text-sm">
            Endpoint: <code className="font-mono">{connect.data.url}</code>
          </p>
          {/* One panel with a tab per app, instead of six cards. */}
          <Panel>
            <Tabs
              value={
                connect.data.clients.some((snippet) => snippet.client === selected)
                  ? selected
                  : connect.data.clients[0]?.client
              }
              onValueChange={(value) => onSelect?.(value)}
            >
              <div className="border-b px-3.5 pt-1">
                {/* Every app stays in sight: the row wraps instead of scrolling sideways. */}
                <TabsList
                  aria-label="Apps"
                  className="flex-wrap gap-y-0 overflow-visible border-b-0 group-data-[orientation=horizontal]/tabs:h-auto"
                >
                  {connect.data.clients.map((snippet) => (
                    <TabsTrigger
                      key={snippet.client}
                      value={snippet.client}
                      className="group-data-[variant=default]/tabs-list:h-10"
                    >
                      {snippet.title}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </div>
              <PanelBody>
                {connect.data.clients.map((snippet) => (
                  <TabsContent
                    key={snippet.client}
                    value={snippet.client}
                    forceMount
                    className="data-[state=inactive]:hidden"
                  >
                    <SnippetView snippet={snippet} />
                  </TabsContent>
                ))}
              </PanelBody>
            </Tabs>
          </Panel>
        </div>
      )}
    </section>
  );
}
