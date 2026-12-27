// One call's detail (the Call log and a server's Activity tab share it): the summary, the clean
// error with the raw response behind a disclosure, the estimated tokens, and the stored
// arguments and result. Everything wraps inside the panel; nothing scrolls the page sideways.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ChevronDownIcon, PlayIcon, XIcon } from 'lucide-react';
import {
  revealName,
  splitFullToolName,
  type CallDetail,
  type CallSummary,
  type ExecuteStructured,
  type StoredBody,
} from '@mcpier/shared';
import { CallImages } from '@/components/call-images';
import { InfoTip } from '@/components/kit';
import { formatMs, prettyBody, useCallDetail } from '@/lib/call-log';
import { cn } from '@/lib/utils';
import { CopyButton, ErrorMessage, formatTime, LoadingRows } from '@/components/common';
import { ErrorBlock } from '@/components/error-block';
import { KeyValues, Panel, PanelBody, PanelHeader } from '@/components/kit';
import { CardChip, OutcomeBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

export const clientLabel = (client: CallSummary['client']) =>
  client.name ? `${client.name}${client.version ? ` ${client.version}` : ''}` : '(unnamed client)';

/**
 * A stored script, read-only: numbered lines (an error names its line) that wrap inside the
 * panel, unlike the editor, which keeps long lines whole for its gutter (TR-032).
 */
function ScriptView({ code }: { code: string }) {
  return (
    <pre
      aria-label="Script"
      className="bg-panel-2 m-0 max-h-80 overflow-y-auto rounded-lg border py-2.5 font-mono text-xs"
    >
      {code.split('\n').map((line, index) => (
        <span key={index} className="grid grid-cols-[2.75rem_minmax(0,1fr)]" data-line={index + 1}>
          <span aria-hidden="true" className="text-faint pr-2.5 text-right select-none">
            {index + 1}
          </span>
          <span className="wrap-anywhere pr-3 whitespace-pre-wrap">{line || ' '}</span>
        </span>
      ))}
    </pre>
  );
}

export function toolHref(call: { tool: string; server?: string; skill?: string }): string | undefined {
  if (call.server && call.skill !== undefined)
    return `/servers/${encodeURIComponent(call.server)}?tab=skills`;
  const parts = splitFullToolName(call.tool);
  if (!call.server || !parts) return undefined;
  return `/servers/${encodeURIComponent(call.server)}?tab=tools&tool=${encodeURIComponent(parts.tool)}`;
}

function Body({ title, body }: { title: string; body: StoredBody | undefined }) {
  const [open, setOpen] = useState(true);
  if (!body) {
    return (
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="text-muted-foreground text-sm">None.</p>
      </div>
    );
  }
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="flex items-center justify-between gap-2">
        <CollapsibleTrigger asChild>
          <Button type="button" variant="ghost" size="sm" className="text-foreground px-1 font-semibold">
            <ChevronDownIcon aria-hidden="true" className={cn('motion-state', open ? '' : '-rotate-90')} />
            {title}
          </Button>
        </CollapsibleTrigger>
        <CopyButton text={body.text} label={`Copy ${title.toLowerCase()}`} />
      </div>
      <CollapsibleContent>
        {body.truncated ? <p className="text-faint mb-1 text-xs">Cut at 64 KB when it was stored.</p> : null}
        <pre
          aria-label={title}
          className="wrap-anywhere bg-panel-2 max-h-96 overflow-y-auto rounded-lg border p-3 font-mono text-xs whitespace-pre-wrap"
        >
          {prettyBody(body.text)}
        </pre>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** A stored body as JSON, when it was stored whole. */
function parsedBody(body: StoredBody | undefined): unknown {
  if (!body || body.truncated) return undefined;
  try {
    return JSON.parse(body.text) as unknown;
  } catch {
    return undefined;
  }
}

/** A script's own parts: the code, what it returned, its logs and the tool calls it made. */
function ScriptParts({ call, onOpen }: { call: CallDetail; onOpen?: (id: number) => void }) {
  const code = (parsedBody(call.arguments) as { code?: unknown } | undefined)?.code;
  const structured = (parsedBody(call.result) as { structuredContent?: ExecuteStructured } | undefined)
    ?.structuredContent;
  return (
    <div className="space-y-3" data-testid="script-detail">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="m-0 text-sm font-semibold">Script</h3>
          {typeof code === 'string' ? <CopyButton text={code} label="Copy the script" /> : null}
        </div>
        {typeof code === 'string' ? (
          <ScriptView code={code} />
        ) : (
          <p className="text-muted-foreground m-0 text-sm">
            {call.bodiesStored
              ? 'The script was cut when it was stored.'
              : 'Not stored (Store call bodies was off).'}
          </p>
        )}
      </div>
      {structured ? (
        <>
          <div className="space-y-1.5">
            <h3 className="m-0 text-sm font-semibold">Returned</h3>
            <pre
              aria-label="Returned value"
              className="wrap-anywhere bg-panel-2 max-h-64 overflow-y-auto rounded-lg border p-3 font-mono text-xs whitespace-pre-wrap"
            >
              {structured.error
                ? `${structured.error.name}: ${structured.error.message}${structured.error.line !== undefined ? ` (line ${structured.error.line}, column ${structured.error.column})` : ''}`
                : structured.truncated
                  ? 'Cut at the result size limit.'
                  : JSON.stringify(structured.result, null, 2)}
            </pre>
          </div>
          <div className="space-y-1.5">
            <h3 className="m-0 text-sm font-semibold">Logs</h3>
            {structured.logs.length === 0 ? (
              <p className="text-muted-foreground m-0 text-sm">None.</p>
            ) : (
              <pre
                aria-label="Logs"
                className="wrap-anywhere bg-panel-2 max-h-48 overflow-y-auto rounded-lg border p-3 font-mono text-xs whitespace-pre-wrap"
              >
                {structured.logs.join('\n')}
              </pre>
            )}
          </div>
        </>
      ) : null}
      <div className="space-y-1.5">
        <h3 className="m-0 text-sm font-semibold">
          Tool calls <span className="text-faint font-normal">({call.calls?.length ?? 0})</span>
        </h3>
        {call.calls && call.calls.length > 0 ? (
          <ul className="m-0 list-none space-y-1 p-0">
            {call.calls.map((inner) => (
              <li key={inner.id} className="flex min-w-0 items-center gap-2 text-sm">
                <OutcomeBadge outcome={inner.outcome} />
                <button
                  type="button"
                  className="min-w-0 truncate font-mono text-xs hover:underline"
                  onClick={() => onOpen?.(inner.id)}
                  disabled={!onOpen}
                >
                  {inner.tool}
                </button>
                <span className="text-faint ml-auto shrink-0 text-xs tabular-nums">
                  {inner.estimatedTokens !== undefined
                    ? `${inner.estimatedTokens.toLocaleString()} tok · `
                    : ''}
                  {formatMs(inner.durationMs)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground m-0 text-sm">None.</p>
        )}
      </div>
      {call.images && call.images.length > 0 ? (
        <CallImages
          images={call.images}
          callTools={new Map((call.calls ?? []).map((inner) => [inner.id, inner.tool]))}
          {...(onOpen ? { onOpen } : {})}
        />
      ) : null}
    </div>
  );
}

export function CallDetailPanel({
  id,
  onClose,
  onOpen,
}: {
  id: number;
  onClose: () => void;
  /** Opens another call (a script's tool call, or the script a call was made by). */
  onOpen?: (id: number) => void;
}) {
  const detail = useCallDetail(id);
  const navigate = useNavigate();
  const call = detail.data;
  let testerArguments: Record<string, unknown> | undefined;
  if (call?.arguments && !call.arguments.truncated) {
    try {
      const parsed: unknown = JSON.parse(call.arguments.text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
        testerArguments = parsed as Record<string, unknown>;
    } catch {
      testerArguments = undefined;
    }
  }
  const href = call ? toolHref(call) : undefined;
  return (
    <Panel aria-label="Call detail" className="xl:sticky xl:top-[68px] xl:self-start">
      <PanelHeader
        title={call?.script ? `Script ${id}` : call?.skill !== undefined ? `Skill read ${id}` : `Call ${id}`}
        actions={
          <>
            {call?.card ? (
              <CardChip title={`The client showed this tool's card in the chat (${call.card})`} />
            ) : null}
            {call ? <OutcomeBadge outcome={call.outcome} skill={call.skill !== undefined} /> : null}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Close the call detail"
              onClick={onClose}
            >
              <XIcon aria-hidden="true" />
            </Button>
          </>
        }
      />
      <PanelBody className="space-y-4">
        {detail.isPending ? <LoadingRows rows={3} label="Loading the call" /> : null}
        {detail.error ? <ErrorMessage error={detail.error} title="Cannot load the call" /> : null}
        {call ? (
          <>
            <KeyValues
              rows={[
                [
                  call.skill !== undefined ? 'Skill' : 'Tool',
                  <span className="font-mono text-xs">
                    {href ? (
                      <Link to={href} className="hover:underline">
                        {call.tool}
                      </Link>
                    ) : (
                      call.tool
                    )}
                  </span>,
                ],
                ...(call.skill !== undefined
                  ? ([['File', <span className="font-mono text-xs">{revealName(call.skill)}</span>]] as [
                      string,
                      React.ReactNode,
                    ][])
                  : []),
                [
                  'Server',
                  call.server ? (
                    <Link to={`/servers/${encodeURIComponent(call.server)}`} className="hover:underline">
                      {call.server}
                    </Link>
                  ) : (
                    '—'
                  ),
                ],
                [
                  'Client',
                  <>
                    {clientLabel(call.client)} <span className="text-faint">({call.era})</span>
                  </>,
                ],
                ...(call.profile ? ([['Profile', call.profile]] as [string, string][]) : []),
                ...(call.account ? ([['Account', call.account]] as [string, string][]) : []),
                ...(call.parentId !== undefined
                  ? ([
                      [
                        'Made by',
                        <button
                          type="button"
                          className="hover:underline"
                          onClick={() => onOpen?.(call.parentId!)}
                        >
                          script {call.parentId}
                        </button>,
                      ],
                    ] as [string, React.ReactNode][])
                  : []),
                ...(call.script
                  ? ([
                      [
                        'Kept out',
                        <span className="inline-flex items-center gap-1">
                          ~{(call.keptOutTokens ?? 0).toLocaleString()} tokens
                          <InfoTip label="About tokens kept out">
                            An estimate of what the model would have read had it made the script's tool calls
                            itself: their result tokens minus the script's own result.
                          </InfoTip>
                        </span>,
                      ],
                    ] as [string, React.ReactNode][])
                  : []),
                ['Time', formatTime(call.at)],
                ['Duration', formatMs(call.durationMs)],
                [
                  'Est. tokens',
                  call.estimatedTokens !== undefined ? (
                    <span title="Estimated from the result's size: about 4 bytes per token">
                      {call.estimatedTokens.toLocaleString()}
                    </span>
                  ) : (
                    <span className="text-faint">not recorded (before 1.1.0)</span>
                  ),
                ],
                ['Trace id', <span className="font-mono text-xs">{call.traceId ?? '—'}</span>],
              ]}
            />
            {call.errorText ? (
              <ErrorBlock
                message={call.errorMessage ?? call.errorText}
                raw={call.errorText}
                code={call.errorCode}
              />
            ) : null}
            {call.script ? (
              <ScriptParts call={call} {...(onOpen ? { onOpen } : {})} />
            ) : call.skill !== undefined ? (
              <p className="text-muted-foreground m-0 text-sm" role="note">
                The text is not stored here: read it on the server's Skills tab.
              </p>
            ) : call.bodiesStored ? (
              <div className="space-y-3">
                <Body title="Arguments" body={call.arguments} />
                {call.images && call.images.length > 0 ? <CallImages images={call.images} /> : null}
                <Body title="Result" body={call.result} />
              </div>
            ) : (
              <p className="text-muted-foreground text-sm" role="note">
                Arguments and result were not stored: <strong>Store call bodies</strong> was off. Turn it on
                in{' '}
                <Link to="/settings" className="underline">
                  Settings
                </Link>{' '}
                for new calls.
              </p>
            )}
            {testerArguments && !call.script ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  navigate(`/tools?tab=try&tool=${encodeURIComponent(call.tool)}`, {
                    state: { arguments: testerArguments },
                  })
                }
              >
                <PlayIcon aria-hidden="true" />
                Run again in Try a tool
              </Button>
            ) : null}
          </>
        ) : null}
      </PanelBody>
    </Panel>
  );
}
