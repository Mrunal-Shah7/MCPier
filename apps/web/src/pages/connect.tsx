import type { ClientSnippet } from '@mcpier/shared';
import { InfoIcon } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { DEFAULT_PROFILE } from '@mcpier/shared';
import { useConnect } from '@/lib/queries';
import { ProfilePicker } from '@/components/profile-filter';
import { CopyButton, ErrorMessage, LoadingRows } from '@/components/common';
import { InfoTip, Panel, PanelBody } from '@/components/kit';
import { Chip } from '@/components/status-badge';

function SnippetCard({ snippet }: { snippet: ClientSnippet }) {
  return (
    <Panel data-client={snippet.client} aria-label={`${snippet.title} snippet`}>
      <div className="flex flex-wrap items-center gap-2 border-b px-3.5 py-2.5">
        <span
          aria-hidden="true"
          className="bg-panel-3 grid size-[22px] place-items-center rounded-md text-[11px] font-bold"
        >
          {snippet.title.charAt(0)}
        </span>
        <h2 className="text-[13px] font-semibold">{snippet.title}</h2>
        <Chip>{snippet.transport === 'stdio' ? 'stdio bridge' : 'HTTP'}</Chip>
        <span className="flex-1" />
        <InfoTip label={`Where the ${snippet.title} snippet goes`}>
          <span className="block space-y-1">
            {snippet.configLocations.length > 0 ? (
              <span className="block">
                {snippet.configLocations.length === 1 ? 'Config file: ' : 'Config file (one of): '}
                {snippet.configLocations.join(' · ')}
              </span>
            ) : null}
            {snippet.steps.map((step) => (
              <span key={step} className="block">
                {step}
              </span>
            ))}
          </span>
        </InfoTip>
      </div>
      <PanelBody className="space-y-3">
        <pre className="wrap-anywhere bg-panel-2 m-0 rounded-lg border p-3 font-mono text-[11.5px] whitespace-pre-wrap">
          {snippet.snippet}
        </pre>
        {snippet.configLocations.length > 0 ? (
          <ul className="text-faint wrap-anywhere m-0 list-none p-0 font-mono text-[11px]">
            {snippet.configLocations.map((location) => (
              <li key={location}>{location}</li>
            ))}
          </ul>
        ) : null}
        <ol className="sr-only">
          {snippet.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <CopyButton text={snippet.snippet} label={`Copy the ${snippet.title} snippet`} />
      </PanelBody>
    </Panel>
  );
}

/**
 * Manual setup (the Connect page before Sprint 10, now a section of the Clients page): the
 * copy-ready snippets for each client, with this machine's paths and port, and the profile picker.
 */
export function ManualSetupSection() {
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
              className="border-tone-info/35 bg-tone-info-soft text-tone-info-text m-0 flex items-start gap-2 rounded-[10px] border px-3.5 py-2.5 text-sm"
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
              className="border-tone-info/35 bg-tone-info-soft text-tone-info-text m-0 flex items-start gap-2 rounded-[10px] border px-3.5 py-2.5 text-sm"
            >
              <InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>{connect.data.hint}</span>
            </p>
          ) : null}
          <p className="m-0 text-sm">
            Endpoint: <code className="font-mono">{connect.data.url}</code>
          </p>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {connect.data.clients.map((snippet) => (
              <SnippetCard key={snippet.client} snippet={snippet} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
