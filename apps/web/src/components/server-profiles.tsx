// A server's profiles (Sprint 8): the chips on its Overview with an edit dialog, and the picker
// of the Add server form. The default profile always includes every server, so only named
// profiles are listed.
import { DEFAULT_PROFILE } from '@mcpier/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { PencilIcon } from 'lucide-react';
import type { ServerSummary } from '@mcpier/shared';
import { describeError } from '@/lib/api';
import { namedProfiles, useProfiles, useSetServerProfiles } from '@/lib/profiles';
import { cn } from '@/lib/utils';
import { Chip } from '@/components/status-badge';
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
import { Label } from '@/components/ui/label';

/** Checkboxes for the named profiles: the dialog below and the Add server form. */
export function ProfileChecks({
  value,
  onChange,
  idPrefix,
  className,
  includeDefault = false,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  idPrefix: string;
  className?: string;
  /** Offer the built-in default profile too (Apply to client). */
  includeDefault?: boolean;
}) {
  const named = [
    ...(includeDefault ? [{ name: DEFAULT_PROFILE }] : []),
    ...namedProfiles(useProfiles().data),
  ];
  return (
    <ul className={cn('m-0 flex list-none flex-wrap gap-2 p-0', className)}>
      {named.map((profile) => {
        const id = `${idPrefix}-${profile.name}`;
        const checked = value.includes(profile.name);
        return (
          <li key={profile.name}>
            <label
              htmlFor={id}
              className={cn(
                'flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[13px]',
                checked ? 'border-brand/50 bg-brand-soft' : 'hover:bg-panel-2',
              )}
            >
              <Checkbox
                id={id}
                checked={checked}
                onCheckedChange={(on) =>
                  onChange(
                    on === true
                      ? [...value.filter((name) => name !== profile.name), profile.name]
                      : value.filter((name) => name !== profile.name),
                  )
                }
              />
              {profile.name}
            </label>
          </li>
        );
      })}
    </ul>
  );
}

/** The Overview's "Profiles" field: chips and an edit action. */
export function ServerProfiles({ server }: { server: ServerSummary }) {
  const profiles = useProfiles();
  const named = namedProfiles(profiles.data);
  const save = useSetServerProfiles(server.name);
  const { notify } = useToast();
  const [editing, setEditing] = useState(false);
  const current = server.profiles ?? [];
  const [wanted, setWanted] = useState<string[]>(current);

  if (named.length === 0) {
    return (
      <span className="text-faint">
        default only ·{' '}
        <Link to="/profiles/new" className="hover:underline">
          Create a profile
        </Link>
      </span>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {current.length === 0 ? <span className="text-faint">default only</span> : null}
      {current.map((name) => (
        <Chip key={name}>
          <Link to="/profiles" className="hover:underline">
            {name}
          </Link>
        </Chip>
      ))}
      <Button
        type="button"
        variant="ghost"
        size="xs"
        aria-label={`Edit the profiles of ${server.name}`}
        onClick={() => {
          setWanted(current);
          setEditing(true);
        }}
      >
        <PencilIcon aria-hidden="true" />
        Edit
      </Button>
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Profiles of {server.name}</DialogTitle>
            <DialogDescription>Clients on a profile see only its servers.</DialogDescription>
          </DialogHeader>
          <Label className="sr-only">Profiles</Label>
          <ProfileChecks value={wanted} onChange={setWanted} idPrefix="server-profile" />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={save.isPending}
              onClick={() =>
                save.mutate(
                  { profiles: named, wanted },
                  {
                    onSuccess: () => {
                      setEditing(false);
                      notify('success', `Saved the profiles of ${server.name}.`);
                    },
                    onError: (error) => notify('error', describeError(error).message),
                  },
                )
              }
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
