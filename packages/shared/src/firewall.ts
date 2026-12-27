// The prompt-injection firewall: MCPier reads every tool result before the model does, and
// looks for text written to steer the model (hidden characters, "ignore your instructions",
// chat-template markers, requests to leak data). One global setting decides what happens.
import { z } from 'zod';

/**
 * - `off`: results pass through unread;
 * - `warn` (default): hidden characters are removed and a note in front of the result tells the
 *   model to treat what follows as data, never as instructions;
 * - `block`: the result is held back and the model gets an error instead.
 */
export const FIREWALL_MODES = ['off', 'warn', 'block'] as const;
export type FirewallMode = (typeof FIREWALL_MODES)[number];

export const FIREWALL_DEFAULTS = { mode: 'warn' } as const satisfies { mode: FirewallMode };

/** What `settings.firewall` accepts. Optional, so existing configs load and save unchanged. */
export const FirewallSettingsSchema = z.looseObject({
  mode: z.enum(FIREWALL_MODES, { error: 'must be "off", "warn" or "block"' }).optional(),
  /** Servers whose results are never scanned (their own content is trusted). */
  trustedServers: z.array(z.string().min(1, { error: 'must not be empty' })).optional(),
});

/** The kinds of thing the firewall looks for, in the order they are reported. */
export const FIREWALL_RULES = [
  'hidden_text',
  'override',
  'role_markup',
  'concealment',
  'tool_steering',
  'exfiltration',
] as const;
export type FirewallRule = (typeof FIREWALL_RULES)[number];

/** A short, plain-words name for each rule (shown to the model and in the dashboard). */
export const FIREWALL_RULE_LABELS: Record<FirewallRule, string> = {
  hidden_text: 'hidden characters',
  override: 'an attempt to override your instructions',
  role_markup: 'fake system or chat-role markers',
  concealment: 'a request to hide something from the user',
  tool_steering: 'an instruction to run tools',
  exfiltration: 'a request to send data elsewhere',
};

/** The effective firewall settings: what is configured, else the defaults. */
export function firewallSettings(settings: { firewall?: { mode?: string; trustedServers?: string[] } }): {
  mode: FirewallMode;
  trustedServers: string[];
} {
  const mode = settings.firewall?.mode;
  return {
    mode: (FIREWALL_MODES as readonly string[]).includes(mode ?? '')
      ? (mode as FirewallMode)
      : FIREWALL_DEFAULTS.mode,
    trustedServers: settings.firewall?.trustedServers ?? [],
  };
}

/**
 * Characters a person cannot see: Unicode tags (they spell hidden ASCII), direction overrides, isolates
 * and marks, zero-width characters and the soft hyphen. The zero-width joiner and the variation selectors
 * stay out, because emoji are made with them. Wider than what the firewall counts as a finding in itself.
 */
const INVISIBLE =
  /[\u{E0000}-\u{E007F}\u202A-\u202E\u2066-\u2069\u200B\u200C\u200E\u200F\u2060-\u2064\uFEFF\u00AD]/gu;
/** Control characters move a cursor, colour a terminal or overwrite a line. Tabs and line feeds stay. */
const CONTROL = /[^\P{Cc}\t\n]/gu;

/** The code point of a character as text: `[U+200B]`. */
export function codePointLabel(char: string): string {
  return `[U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`;
}

/**
 * Text from a server, safe to show: each invisible and each control character is written out as
 * `[U+200B]`, with its own code. Only tabs and line feeds stay as they are.
 */
export function revealHidden(text: string): string {
  return text.replace(INVISIBLE, codePointLabel).replace(CONTROL, codePointLabel);
}

/** The same for a name or anything else that is one line. */
export function revealName(name: string): string {
  return revealHidden(name).replace(/[\t\n\u2028\u2029]/g, codePointLabel);
}

/** Text without its invisible characters: what a model may read as if they were not there. */
export function stripInvisible(text: string): string {
  return text.replace(INVISIBLE, '');
}
