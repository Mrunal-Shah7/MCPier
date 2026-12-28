// Adding a skill of the owner's own, or taking a newer version of one (change 034): where it comes from,
// then what it is, then the saving. What it says is drawn as text, with what is hidden written out.
import { useEffect, useRef, useState } from 'react';
import {
  OWN_SKILL_MAX_BYTES,
  OWN_SKILL_MAX_FILES,
  revealHidden,
  revealName,
  type OwnSkillInfo,
  type SkillPreview,
  type SkillPreviewRequest,
} from '@mcpier/shared';
import { readFiles, useSaveSkill, useSkillPreview } from '@/lib/own-skills';
import { namedProfiles, useProfiles } from '@/lib/profiles';
import { useServers } from '@/lib/queries';
import { ErrorMessage, LoadingRows } from '@/components/common';
import { Segmented } from '@/components/kit';
import { Warning } from '@/components/server-changes';
import { ProfileChecks } from '@/components/server-profiles';
import { ServerText, sizeOf } from '@/components/server-skills';
import { useToast } from '@/components/toaster';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { Select } from '@/components/ui/select';

export interface Place {
  server: string;
  /** Undefined: every profile. */
  profiles: string[] | undefined;
}
export const placeOf = (skill?: OwnSkillInfo): Place => ({
  server: skill?.server ?? '',
  profiles: skill?.profiles,
});
/** As the API takes it: what is not wanted is taken away. */
export const placeRequest = ({ server, profiles }: Place) => ({
  server: server || null,
  profiles: server ? null : (profiles ?? null),
});

/** Which clients have it: those with a server, or those on some profiles. */
export function PlaceFields({
  value,
  onChange,
  idPrefix,
}: {
  value: Place;
  onChange: (next: Place) => void;
  idPrefix: string;
}) {
  const servers = useServers().data?.servers ?? [];
  const named = namedProfiles(useProfiles().data);
  const gone = value.server && !servers.some(({ name }) => name === value.server);
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-server`}>Belongs to</Label>
        <Select
          id={`${idPrefix}-server`}
          value={value.server}
          onChange={(event) => onChange({ ...value, server: event.target.value })}
        >
          <option value="">No server in particular</option>
          {gone ? <option value={value.server}>{value.server} (not here any more)</option> : null}
          {servers.map(({ name }) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
        {value.server ? (
          <p className="text-muted-foreground m-0 text-xs">
            Clients have it while {value.server} is on and in their profile.
          </p>
        ) : null}
      </div>
      {!value.server && (named.length > 0 || value.profiles !== undefined) ? (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={value.profiles === undefined}
              onCheckedChange={(on) => onChange({ ...value, profiles: on === true ? undefined : [] })}
            />
            Every profile has it
          </label>
          {value.profiles !== undefined ? (
            <ProfileChecks
              value={value.profiles}
              onChange={(profiles) => onChange({ ...value, profiles })}
              idPrefix={idPrefix}
              includeDefault
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Shown({ preview }: { preview: SkillPreview }) {
  const { replaces } = preview;
  return (
    <div className="space-y-3">
      <div>
        <h3 className="wrap-anywhere m-0 font-mono text-sm font-semibold">{revealName(preview.name)}</h3>
        <p className="wrap-anywhere m-0 mt-1 text-sm whitespace-pre-wrap">
          {revealHidden(preview.description)}
        </p>
        {preview.source ? (
          <p className="text-muted-foreground wrap-anywhere m-0 mt-1 text-xs">From {preview.source.url}</p>
        ) : null}
      </div>
      {replaces ? (
        <div role="note" className="rounded-lg border px-3 py-2 text-sm">
          <p className="m-0">This replaces the one you have. Where it belongs and its switch stay.</p>
          <ul aria-label="What differs" className="text-muted-foreground m-0 mt-1 list-none p-0 text-xs">
            {(['added', 'changed', 'removed'] as const).flatMap((kind) =>
              replaces[kind].map((path) => (
                <li key={`${kind}-${path}`} className="wrap-anywhere">
                  {kind}: <span className="font-mono">{revealName(path)}</span>
                </li>
              )),
            )}
            {replaces.added.length + replaces.changed.length + replaces.removed.length === 0 ? (
              <li>Nothing in it differs.</li>
            ) : null}
          </ul>
        </div>
      ) : null}
      {preview.findings.map(({ file, warning }) => (
        <Warning key={file} title={`The firewall found something in ${revealName(file)}`} warning={warning} />
      ))}
      <ServerText label="Text of SKILL.md">{preview.text}</ServerText>
      <p className="text-muted-foreground wrap-anywhere m-0 text-xs">
        {preview.files.length} {preview.files.length === 1 ? 'file' : 'files'}:{' '}
        {preview.files.map(({ path, size }) => `${revealName(path)} (${sizeOf(size)})`).join(', ')}
        {preview.ignored.length > 0
          ? `. Left out: ${preview.ignored.length} that are no part of a skill`
          : ''}
        .
      </p>
    </div>
  );
}

const SOURCES = [
  { value: 'github', label: 'GitHub' },
  { value: 'folder', label: 'Folder' },
  { value: 'file', label: 'File' },
] as const;
type Source = (typeof SOURCES)[number]['value'];

export function AddSkillDialog({
  update,
  onClose,
}: {
  /** Take the newest version of this one instead of adding. */
  update?: string | undefined;
  onClose: () => void;
}) {
  const [source, setSource] = useState<Source>('github');
  const [url, setUrl] = useState('');
  const [place, setPlace] = useState<Place>(placeOf());
  const [accepted, setAccepted] = useState(false);
  const [problem, setProblem] = useState<string>();
  const look = useSkillPreview();
  const save = useSaveSkill();
  const { notify } = useToast();
  const answer = look.data;
  const preview = answer && !('choices' in answer) ? answer : undefined;
  const choices = answer && 'choices' in answer ? answer.choices : undefined;

  const ask = (request: SkillPreviewRequest) => {
    setAccepted(false);
    setProblem(undefined);
    save.reset();
    look.mutate(request);
  };
  // React runs an effect twice in development; one look is enough.
  const asked = useRef(false);
  useEffect(() => {
    if (update === undefined || asked.current) return;
    asked.current = true;
    ask({ update });
    // Only when it opens.
  }, []);

  const pick = async (list: File[]) => {
    const files = list.filter(
      ({ webkitRelativePath }) => !/(^|\/)(\.git|node_modules)\//.test(webkitRelativePath),
    );
    if (files.length === 0) return;
    const bytes = files.reduce((sum, { size }) => sum + size, 0);
    if (files.length > OWN_SKILL_MAX_FILES || bytes > OWN_SKILL_MAX_BYTES) {
      look.reset();
      setProblem(
        `This has ${files.length} files and ${(bytes / 1024 / 1024).toFixed(1)} MB. A skill may have ${OWN_SKILL_MAX_FILES} files and ${OWN_SKILL_MAX_BYTES / 1024 / 1024} MB.`,
      );
      return;
    }
    try {
      ask({ files: await readFiles(files) });
    } catch (error) {
      setProblem((error as Error).message);
    }
  };

  const finish = () => {
    if (!preview) return;
    save.mutate(
      {
        previewId: preview.previewId,
        ...(preview.findings.length > 0 ? { acceptFindings: true } : {}),
        ...(preview.replaces ? {} : placeRequest(place)),
      },
      {
        onSuccess: ({ name }) => {
          notify('success', `Saved ${name}`, 'Clients that are connected may need to reconnect to see it.');
          onClose();
        },
      },
    );
  };

  const risky = (preview?.findings.length ?? 0) > 0;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{update === undefined ? 'Add a skill' : `Newest version of ${update}`}</DialogTitle>
          <DialogDescription>
            {update === undefined
              ? 'A skill is a folder with a SKILL.md that tells agents how to do something. You see it before it is saved.'
              : 'Read what changed. The one you have stays until you save.'}
          </DialogDescription>
        </DialogHeader>
        {update === undefined ? (
          <div className="space-y-3">
            <Segmented label="Where the skill is" value={source} options={SOURCES} onChange={setSource} />
            {source === 'github' ? (
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (url.trim() && !look.isPending) ask({ url: url.trim() });
                }}
              >
                <div className="min-w-0 flex-1 basis-64 space-y-1.5">
                  <Label htmlFor="skill-url">Address on GitHub</Label>
                  <Input
                    id="skill-url"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                    placeholder="https://github.com/owner/repository/tree/main/skills/my-skill"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                <Button type="submit" variant="outline" disabled={!url.trim() || look.isPending}>
                  Look
                </Button>
              </form>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="skill-files">
                  {source === 'folder' ? "The skill's folder" : 'A SKILL.md'}
                </Label>
                <Input
                  // Another input for each: a browser keeps what the first one had chosen.
                  key={source}
                  id="skill-files"
                  type="file"
                  {...(source === 'folder'
                    ? { webkitdirectory: '', multiple: true }
                    : { accept: '.md,.markdown' })}
                  onChange={(event) => {
                    void pick([...(event.target.files ?? [])]);
                  }}
                  // Emptied first, so that the same file can be chosen again after it was changed.
                  onClick={(event) => {
                    event.currentTarget.value = '';
                  }}
                />
              </div>
            )}
          </div>
        ) : null}
        {problem ? (
          <p role="alert" className="text-tone-bad-text m-0 text-sm">
            {problem}
          </p>
        ) : null}
        {look.isPending ? <LoadingRows rows={3} label="Looking at the skill" /> : null}
        {look.error && !problem ? <ErrorMessage error={look.error} title="This cannot be added" /> : null}
        {choices && !look.isPending ? (
          <section aria-label="Skills at this address" className="space-y-2">
            <p className="m-0 text-sm">There are {choices.length} skills at this address. Choose one:</p>
            <ul className="m-0 max-h-72 list-none space-y-1 overflow-y-auto p-0">
              {choices.map(({ path, url: at }) => (
                <li key={path}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-auto max-w-full py-1.5 text-left font-mono"
                    onClick={() => {
                      setUrl(at);
                      ask({ url: at });
                    }}
                  >
                    <span className="wrap-anywhere whitespace-normal">{revealName(path)}</span>
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {preview && !look.isPending && !problem ? (
          <>
            <Shown preview={preview} />
            {preview.replaces ? null : <PlaceFields value={place} onChange={setPlace} idPrefix="add-skill" />}
            {risky ? (
              <label className="flex items-start gap-2 text-sm">
                <Checkbox checked={accepted} onCheckedChange={(on) => setAccepted(on === true)} />
                <span>I have read it. Save it although its text looks written to steer the model.</span>
              </label>
            ) : null}
          </>
        ) : null}
        {save.error ? <ErrorMessage error={save.error} title="Not saved" /> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={
              !preview || look.isPending || Boolean(problem) || save.isPending || (risky && !accepted)
            }
            onClick={finish}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
