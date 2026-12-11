/** "The default (work)", or "The default" when the default account is itself called "default". */
export function defaultAccountLabel(name: string | undefined, lead: string): string {
  return !name || name === 'default' ? lead : `${lead} (${name})`;
}
