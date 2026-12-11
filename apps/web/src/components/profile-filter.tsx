// The profile filter of the Call log, Usage and Activity, and the profile pickers of the Connect
// page and the Tester. The filter appears only when at least one named profile exists.
import { useId } from 'react';
import { DEFAULT_PROFILE } from '@mcpier/shared';
import { namedProfiles, useProfiles } from '@/lib/profiles';
import { cn } from '@/lib/utils';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

const ANY = '';

/** "All profiles", "default", then each named profile. Nothing without named profiles. */
export function ProfileFilter({
  value,
  onChange,
  className = 'w-full sm:w-40',
}: {
  value: string | undefined;
  onChange: (profile: string | undefined) => void;
  className?: string;
}) {
  const id = useId();
  const named = namedProfiles(useProfiles().data);
  if (named.length === 0 && value === undefined) return null;
  const names = named.map((profile) => profile.name);
  return (
    <div>
      <Label htmlFor={id} className="sr-only">
        Profile
      </Label>
      <Select
        id={id}
        controlSize="sm"
        wrapperClassName={className}
        value={value ?? ANY}
        onChange={(event) => onChange(event.target.value || undefined)}
      >
        <option value={ANY}>All profiles</option>
        <option value={DEFAULT_PROFILE}>default</option>
        {names.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
        {value && value !== DEFAULT_PROFILE && !names.includes(value) ? (
          <option value={value}>{value}</option>
        ) : null}
      </Select>
    </div>
  );
}

/** One profile to act as (`default` first). Shown even without named profiles when `always`. */
export function ProfilePicker({
  value,
  onChange,
  label = 'Profile',
  always = false,
  className = 'w-full sm:w-44',
}: {
  value: string;
  onChange: (profile: string) => void;
  label?: string;
  always?: boolean;
  className?: string;
}) {
  const id = useId();
  const named = namedProfiles(useProfiles().data);
  if (named.length === 0 && !always) return null;
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="text-muted-foreground text-xs whitespace-nowrap">
        {label}
      </Label>
      <Select
        id={id}
        controlSize="sm"
        wrapperClassName={cn('min-w-52 shrink-0', className)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value={DEFAULT_PROFILE}>default (every server)</option>
        {named.map((profile) => (
          <option key={profile.name} value={profile.name}>
            {profile.name}
          </option>
        ))}
      </Select>
    </div>
  );
}
