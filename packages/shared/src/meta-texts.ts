// What MCPier's own tools (the meta-tools) and its instructions tell the model, and the owner's own
// texts in their place (change 033). Only the words can be changed: names, inputs and behaviour stay.
import { z } from 'zod';

/** The texts there are: the instructions sent when a client connects, and each meta-tool's description. */
export const META_TEXT_NAMES = [
  'instructions',
  'list_servers',
  'search_tools',
  'call_tool',
  'execute',
  'load_skill',
] as const;
export type MetaTextName = (typeof META_TEXT_NAMES)[number];

export const isMetaTextName = (name: string): name is MetaTextName =>
  (META_TEXT_NAMES as readonly string[]).includes(name);

/** The longest text, in characters. Every client carries them all in each conversation. */
export const META_TEXT_MAX = 2000;

const metaText = z
  .string({ error: 'must be text' })
  // A text from a Windows file has \r\n: kept as \n, as the dashboard's text box does.
  .overwrite((text) => text.replace(/\r\n?/g, '\n').trim())
  .min(1, { error: "must not be empty (remove it to use MCPier's own text)" })
  .max(META_TEXT_MAX, { error: 'must be at most 2,000 characters' })
  .optional();

/** `settings.metaDescriptions`: only the edited texts, by name. Unknown names are kept and not used. */
export const MetaDescriptionsSchema = z.looseObject({
  instructions: metaText,
  list_servers: metaText,
  search_tools: metaText,
  call_tool: metaText,
  execute: metaText,
  load_skill: metaText,
});
export type MetaDescriptions = z.infer<typeof MetaDescriptionsSchema>;

export interface MetaText {
  name: MetaTextName;
  /** A meta-tool's title; absent for the instructions. */
  title?: string;
  /** What clients get now. */
  text: string;
  /** MCPier's own text: what it would send with the current Code mode and accounts. */
  own: string;
  /** `settings.metaDescriptions` holds this name, even if both texts are equal. */
  edited: boolean;
  /** The meta-tool's inputs, as `tools/list` sends them. */
  inputSchema?: Record<string, unknown>;
}

/** `GET /api/meta-texts` */
export interface MetaTextsResponse {
  /** The instructions first, then the meta-tools clients see. */
  texts: MetaText[];
  /**
   * What MCPier says before the instructions, whoever wrote them, while skills are on offer (change 028);
   * absent otherwise.
   */
  fixed?: string;
  /** Some text is edited, whether the Code mode shows its tool or not. */
  anyEdited: boolean;
}

/** One text a restore would change (`BackupPreview.metaTexts`). */
export interface MetaTextChange {
  name: MetaTextName;
  /** The new text; absent when it goes back to MCPier's own. */
  text?: string;
}
