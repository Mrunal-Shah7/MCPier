// The server page's Skills tab (change 028): the skills a server publishes, which of them clients get and
// why not, their files, and what the server says of its use. All of it was written by the server: it is
// drawn as text, with invisible characters written out.
import { useState } from 'react';
import { ChevronDownIcon } from 'lucide-react';
import {
  OWN_SKILLS,
  revealHidden,
  revealName,
  SKILL_STATE_LABELS,
  type ServerDetailResponse,
  type SkillInfo,
  type SkillState,
} from '@mcpier/shared';
import { useOwnSkills } from '@/lib/own-skills';
import { useServerSkills, useSkillFile, useSkillSwitch } from '@/lib/skills';
import { cn } from '@/lib/utils';
import { ErrorMessage, LoadingRows } from '@/components/common';
import { EmptyLine, Panel, PanelBody, PanelHeader, Stack } from '@/components/kit';
import { Warning } from '@/components/server-changes';
import { ToneBadge } from '@/components/status-badge';
import { OwnSkill } from '@/pages/skills';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

export const STATE_TONES: Record<SkillState, 'ok' | 'off' | 'warn'> = {
  on: 'ok',
  off_by_owner: 'off',
  off_by_firewall: 'warn',
};

export const sizeOf = (bytes: number) =>
  bytes < 1024 ? `${bytes} bytes` : `${(bytes / 1024).toFixed(1)} KB`;

export function ServerText({ label, children }: { label: string; children: string }) {
  return (
    <pre
      aria-label={label}
      className="wrap-anywhere bg-panel-2 m-0 max-h-96 overflow-y-auto rounded-lg border p-3 font-mono text-xs whitespace-pre-wrap"
    >
      {revealHidden(children)}
    </pre>
  );
}

function FileText({
  server,
  skill,
  file: { path: file, digest },
}: {
  server: string;
  skill: string;
  file: SkillInfo['files'][number];
}) {
  const read = useSkillFile(server, skill, file, digest);
  if (read.isPending) return <LoadingRows rows={2} label={`Reading ${revealName(file)}`} />;
  if (read.error) return <ErrorMessage error={read.error} title={`Cannot read ${revealName(file)}`} />;
  return read.data.text === undefined ? (
    <p className="text-muted-foreground m-0 text-sm">A binary file of {sizeOf(read.data.size)}.</p>
  ) : (
    <ServerText label={`Text of ${revealName(file)}`}>{read.data.text}</ServerText>
  );
}

/** The files of a skill, one shown at a time. `server` is `@own` for the owner's. */
export function SkillFiles({ server, skill }: { server: string; skill: Pick<SkillInfo, 'name' | 'files'> }) {
  const [chosen, setChosen] = useState(skill.files[0]?.path ?? '');
  // A new listing may have taken the chosen file away.
  const file = skill.files.find(({ path }) => path === chosen) ?? skill.files[0]!;
  return (
    <div className="space-y-3 pt-2">
      <div role="group" aria-label={`Files of ${skill.name}`} className="flex flex-wrap gap-1.5">
        {skill.files.map(({ path, size }) => (
          <Button
            key={path}
            type="button"
            variant={path === file.path ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={path === file.path}
            className="h-auto min-h-7 max-w-full py-1 text-left"
            onClick={() => setChosen(path)}
          >
            <span className="wrap-anywhere font-mono text-xs whitespace-normal">{revealName(path)}</span>
            <span className="text-faint shrink-0 text-[11px]">{sizeOf(size)}</span>
          </Button>
        ))}
      </div>
      <FileText key={file.path} server={server} skill={skill.name} file={file} />
    </div>
  );
}

function Skill({ server, skill, offer }: { server: string; skill: SkillInfo; offer: boolean }) {
  const [open, setOpen] = useState(false);
  const change = useSkillSwitch(server);
  const { name, notNative, finding } = skill;
  return (
    <Panel aria-label={name}>
      <div className="flex flex-wrap items-center gap-2.5 border-b px-3.5 py-2.5">
        <h3 className="wrap-anywhere m-0 font-mono text-[13px] font-semibold">{name}</h3>
        <ToneBadge tone={STATE_TONES[skill.state]}>{SKILL_STATE_LABELS[skill.state]}</ToneBadge>
        {!offer ? <span className="text-faint text-xs">not offered while the server's are off</span> : null}
        <span className="flex-1" />
        <Switch
          aria-label={`Offer ${name}`}
          checked={skill.state === 'on'}
          // Not disabled while it saves: that would take the keyboard's focus away.
          aria-busy={change.isPending}
          onCheckedChange={(on) => !change.isPending && change.mutate({ skill: name, on })}
        />
      </div>
      <PanelBody className="space-y-3">
        <p className="wrap-anywhere m-0 text-sm whitespace-pre-wrap">{revealHidden(skill.description)}</p>
        {finding ? (
          <Warning title={`Found in ${revealName(finding.file)}`} warning={finding.warning} />
        ) : null}
        {notNative ? (
          <p className="text-muted-foreground m-0 text-xs">
            {notNative.reason === 'name_taken'
              ? `Offered only through load_skill: ${notNative.by === OWN_SKILLS ? 'you have' : `${notNative.by} has`} a skill of the same name.`
              : 'Offered only through load_skill: the native list is full.'}
          </p>
        ) : null}
        <Collapsible open={open} onOpenChange={setOpen}>
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-2 px-2"
              aria-label={`Text and files of ${name}`}
            >
              <ChevronDownIcon aria-hidden="true" className={cn('motion-state', open ? '' : '-rotate-90')} />
              Text and files <span className="text-faint text-[11px]">{skill.files.length}</span>
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            {open ? <SkillFiles server={server} skill={skill} /> : null}
          </CollapsibleContent>
        </Collapsible>
      </PanelBody>
    </Panel>
  );
}

export function SkillsTab({ detail }: { detail: ServerDetailResponse }) {
  const server = detail.server.name;
  const list = useServerSkills(server);
  const change = useSkillSwitch(server);
  const mine = (useOwnSkills().data?.skills ?? []).filter((skill) => skill.server === server);
  if (list.isPending) return <LoadingRows label="Loading the skills" />;
  if (list.error) return <ErrorMessage error={list.error} title="Cannot load the skills" />;
  const { skills, unsupported, instructions, offer } = list.data;
  const nothing = skills.length === 0 && unsupported.length === 0 && !instructions;
  return (
    <Stack>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="text-muted-foreground m-0 min-w-0 flex-1 basis-72 text-sm">
          What {server} tells agents about using its tools. MCPier passes it on as the server's words, not
          yours.
        </p>
        <div className="flex items-center gap-2">
          <Switch
            id="offer-skills"
            checked={offer}
            aria-busy={change.isPending}
            onCheckedChange={(on) => !change.isPending && change.mutate({ offer: on })}
          />
          <Label htmlFor="offer-skills">Offer skills and instructions</Label>
        </div>
      </div>
      {mine.map((skill) => (
        <OwnSkill key={skill.name} skill={skill} onServer />
      ))}
      {nothing ? (
        <Panel>
          <EmptyLine>This server sends no skills or instructions.</EmptyLine>
        </Panel>
      ) : null}
      {skills.map((skill) => (
        <Skill key={skill.name} server={server} skill={skill} offer={offer} />
      ))}
      {unsupported.length > 0 ? (
        <Panel aria-label="Not supported">
          <PanelHeader title="Not supported" />
          <PanelBody>
            <ul className="m-0 list-none space-y-1.5 p-0 text-sm">
              {unsupported.map(({ name, reason }, index) => (
                <li key={index} className="wrap-anywhere">
                  <span className="font-mono text-[13px]">{revealName(name)}</span>{' '}
                  <span className="text-muted-foreground">{revealName(reason)}</span>
                </li>
              ))}
            </ul>
          </PanelBody>
        </Panel>
      ) : null}
      {instructions ? (
        <Panel aria-label="Instructions">
          <PanelHeader title="Instructions" />
          <PanelBody className="space-y-3">
            {instructions.warning ? (
              <Warning title="Left out for clients" warning={instructions.warning} />
            ) : instructions.cut ? (
              <p className="text-muted-foreground m-0 text-xs">Clients get the first 2,000 characters.</p>
            ) : null}
            <ServerText label="Text of the instructions">{instructions.text}</ServerText>
          </PanelBody>
        </Panel>
      ) : null}
    </Stack>
  );
}
