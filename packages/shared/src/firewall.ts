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
