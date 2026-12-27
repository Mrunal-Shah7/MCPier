// The Skills page (change 034): the owner's own skills, which can be added, moved, switched, renewed and
// removed here, and below them the ones servers publish, each with the way to its server's tab.
import { useState } from 'react';
import { Link } from 'react-router';
import { useQueries } from '@tanstack/react-query';
import { ChevronDownIcon, PencilIcon, PlusIcon, RefreshCwIcon, Trash2Icon } from 'lucide-react';
import {
  OWN_SKILL_HIDDEN_LABELS,
  OWN_SKILLS,
  revealHidden,
  revealName,
  SKILL_STATE_LABELS,
  SKILLS_API_PATHS,
  type OwnSkillInfo,
  type ServerSkillsResponse,
} from '@mcpier/shared';
import { api } from '@/lib/api';
import { useChangeSkill, useCheckSkills, useOwnSkills, useRemoveSkill } from '@/lib/own-skills';
import { queryKeys, useServers } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { AddSkillDialog, PlaceFields, placeOf, placeRequest } from '@/components/add-skill';
import { ConfirmDialog, EmptyState, ErrorMessage, formatRelative, LoadingRows } from '@/components/common';
import { EmptyLine, PageTitle, Panel, PanelBody, PanelHeader, Stack } from '@/components/kit';
import { Warning } from '@/components/server-changes';
import { SkillFiles, STATE_TONES } from '@/components/server-skills';
import { Chip, ToneBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';

const PAGE_INFO =
  'A skill tells an agent how to do something. Yours reach every connected client as skills of MCPier, marked as added by you. To change the text of one, add it again.';

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

function PlaceDialog({ skill, onClose }: { skill: OwnSkillInfo; onClose: () => void }) {
  const [place, setPlace] = useState(placeOf(skill));
  const change = useChangeSkill(skill.name);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Where {skill.name} belongs</DialogTitle>
          <DialogDescription>Clients elsewhere neither find nor read it.</DialogDescription>
        </DialogHeader>
        <PlaceFields value={place} onChange={setPlace} idPrefix="move-skill" />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={change.isPending}
            onClick={() => change.mutate(placeRequest(place), { onSuccess: onClose })}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One of the owner's skills. On a server's own tab the server is not named again. */
export function OwnSkill({ skill, onServer = false }: { skill: OwnSkillInfo; onServer?: boolean }) {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<'place' | 'remove' | 'update'>();
  const change = useChangeSkill(skill.name);
  const remove = useRemoveSkill();
  const { name, finding, source } = skill;
  return (
    <Panel aria-label={name}>
      <div className="flex flex-wrap items-center gap-2.5 border-b px-3.5 py-2.5">
        <h3 className="wrap-anywhere m-0 font-mono text-[13px] font-semibold">{name}</h3>
        <ToneBadge tone={STATE_TONES[skill.state]}>{SKILL_STATE_LABELS[skill.state]}</ToneBadge>
        <Chip>Yours</Chip>
        {skill.server && !onServer ? <Chip>{skill.server}</Chip> : null}
        {skill.profiles?.map((profile) => (
          <Chip key={profile}>{profile}</Chip>
        ))}
        <span className="flex-1" />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Move ${name}`}
          title="Where it belongs"
          onClick={() => setDialog('place')}
        >
          <PencilIcon aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${name}`}
          title="Remove"
          onClick={() => setDialog('remove')}
        >
          <Trash2Icon aria-hidden="true" />
        </Button>
        <Switch
          aria-label={`Offer ${name}`}
          checked={skill.state === 'on'}
          aria-busy={change.isPending}
          onCheckedChange={(on) => !change.isPending && change.mutate({ on })}
        />
      </div>
      <PanelBody className="space-y-3">
        {skill.hidden ? (
          <p role="note" className="text-tone-warn-text m-0 text-sm">
            No client has it: {lowerFirst(OWN_SKILL_HIDDEN_LABELS[skill.hidden])}.
          </p>
        ) : null}
        {skill.newer ? (
          <div role="note" className="flex flex-wrap items-center gap-2 text-sm">
            <span>GitHub has a newer version.</span>
            <Button type="button" size="sm" variant="outline" onClick={() => setDialog('update')}>
              See what changed
            </Button>
          </div>
        ) : null}
        <p className="wrap-anywhere m-0 text-sm whitespace-pre-wrap">{revealHidden(skill.description)}</p>
        {source ? (
          <p className="text-muted-foreground wrap-anywhere m-0 text-xs">
            From{' '}
            <a href={source.url} target="_blank" rel="noreferrer" className="hover:text-foreground underline">
              {source.repo}
              {source.path ? `/${source.path}` : ''}
            </a>
            , version {source.commit.slice(0, 7)}
            {skill.addedAt ? `, taken ${formatRelative(skill.addedAt)}` : ''}
          </p>
        ) : null}
        {finding ? (
          <Warning title={`Found in ${revealName(finding.file)}`} warning={finding.warning} />
        ) : null}
        {skill.files.length > 0 ? (
          <Collapsible open={open} onOpenChange={setOpen}>
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="-ml-2 px-2"
                aria-label={`Text and files of ${name}`}
              >
                <ChevronDownIcon
                  aria-hidden="true"
                  className={cn('motion-state', open ? '' : '-rotate-90')}
                />
                Text and files <span className="text-faint text-[11px]">{skill.files.length}</span>
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              {open ? <SkillFiles server={OWN_SKILLS} skill={skill} /> : null}
            </CollapsibleContent>
          </Collapsible>
        ) : null}
      </PanelBody>
      {dialog === 'place' ? <PlaceDialog skill={skill} onClose={() => setDialog(undefined)} /> : null}
      {dialog === 'update' ? <AddSkillDialog update={name} onClose={() => setDialog(undefined)} /> : null}
      <ConfirmDialog
        open={dialog === 'remove'}
        onOpenChange={(on) => !on && setDialog(undefined)}
        title={`Remove ${name}?`}
        description="Its files are deleted from MCPier. Clients no longer find it."
        confirmLabel="Remove"
        onConfirm={() => remove.mutate(name)}
      />
    </Panel>
  );
}

/** What the servers publish: how many, and the way to each server's tab. */
function FromServers() {
  const servers = (useServers().data?.servers ?? []).filter(({ skills }) => skills);
  const lists = useQueries({
    queries: servers.map(({ name }) => ({
      queryKey: queryKeys.skills(name),
      queryFn: () => api.get<ServerSkillsResponse>(SKILLS_API_PATHS.list(name)),
    })),
  });
  return (
    <Panel aria-label="From your servers">
      <PanelHeader title="From your servers" />
      {servers.length === 0 ? (
        <EmptyLine>None of your servers publishes a skill.</EmptyLine>
      ) : (
        <ul className="m-0 list-none divide-y p-0">
          {servers.flatMap(({ name: server }, index) =>
            (lists[index]?.data?.skills ?? []).map((skill) => (
              <li key={skill.id} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3.5 py-2.5">
                <Link
                  to={`/servers/${encodeURIComponent(server)}?tab=skills`}
                  className="wrap-anywhere font-mono text-[13px] font-semibold hover:underline"
                >
                  {revealName(skill.name)}
                </Link>
                <Chip>{server}</Chip>
                <ToneBadge tone={lists[index]!.data!.offer ? STATE_TONES[skill.state] : 'off'}>
                  {lists[index]!.data!.offer ? SKILL_STATE_LABELS[skill.state] : 'Off: server'}
                </ToneBadge>
                <p className="text-muted-foreground wrap-anywhere m-0 w-full text-[13px]">
                  {revealName(skill.description)}
                </p>
              </li>
            )),
          )}
        </ul>
      )}
    </Panel>
  );
}

export function SkillsPage() {
  const own = useOwnSkills();
  const check = useCheckSkills();
  const [adding, setAdding] = useState(false);
  const skills = own.data?.skills ?? [];
  const fromGitHub = skills.some(({ source }) => source);
  const add = (
    <Button type="button" onClick={() => setAdding(true)}>
      <PlusIcon aria-hidden="true" />
      Add skill
    </Button>
  );
  return (
    <>
      <PageTitle
        title="Skills"
        info={PAGE_INFO}
        actions={
          <>
            {fromGitHub ? (
              <Button
                type="button"
                variant="outline"
                disabled={check.isPending}
                onClick={() => check.mutate()}
              >
                <RefreshCwIcon aria-hidden="true" />
                Look for newer
              </Button>
            ) : null}
            {skills.length > 0 ? add : null}
          </>
        }
      />
      <Stack>
        {own.isPending ? (
          <LoadingRows label="Loading your skills" />
        ) : own.error ? (
          <ErrorMessage error={own.error} title="Cannot load your skills" />
        ) : skills.length === 0 ? (
          <EmptyState title="No skills of your own yet" action={add}>
            Add one from GitHub, a folder or a file. Every connected agent can then find and read it.
          </EmptyState>
        ) : (
          skills.map((skill) => <OwnSkill key={skill.name} skill={skill} />)
        )}
        {fromGitHub && own.data?.checkedAt ? (
          <p className="text-faint m-0 text-xs">
            Looked for newer versions {formatRelative(own.data.checkedAt)}.
          </p>
        ) : null}
        <FromServers />
      </Stack>
      {adding ? <AddSkillDialog onClose={() => setAdding(false)} /> : null}
    </>
  );
}
