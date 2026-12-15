// Images in a result, kept apart from the text body (change 009). `splitImages` is pure: it
// returns a copy of the result whose image blocks carry a short note in place of their data,
// and the images to store, at most `CALL_IMAGE_LIMIT_BYTES` of decoded data per call.
import {
  CALL_IMAGE_LIMIT_BYTES,
  CALL_IMAGE_TYPES,
  formatImageSize,
  type CallImageNotStored,
} from '@mcpier/shared';

export interface SplitImage {
  index: number;
  mimeType: string;
  bytes: number;
  /** The decoded bytes; absent when the image is not kept. */
  data?: Buffer;
  notStored?: CallImageNotStored;
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const SHOWN_TYPES: readonly string[] = CALL_IMAGE_TYPES;

function decode(data: string): Buffer | undefined {
  const compact = data.replace(/\s+/g, '');
  if (compact.length === 0 || compact.length % 4 !== 0 || !BASE64.test(compact)) return undefined;
  return Buffer.from(compact, 'base64');
}

/** Splits a result's top-level image blocks from it; anything that is not such a result comes back unchanged. */
export function splitImages(result: unknown): { result: unknown; images: SplitImage[] } {
  if (typeof result !== 'object' || result === null || Array.isArray(result)) return { result, images: [] };
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) return { result, images: [] };

  const images: SplitImage[] = [];
  let used = 0;
  let full = false;
  const blocks = content.map((block: unknown) => {
    if (typeof block !== 'object' || block === null) return block;
    const { type, data, mimeType } = block as { type?: unknown; data?: unknown; mimeType?: unknown };
    if (type !== 'image' || typeof data !== 'string') return block;

    const index = images.length;
    const mime = typeof mimeType === 'string' && mimeType !== '' ? mimeType : 'image/png';
    const decoded = decode(data);
    let image: SplitImage;
    let note: string;
    if (!decoded) {
      image = { index, mimeType: mime, bytes: 0, notStored: 'invalid' };
      note = '[image not stored by MCPier: the data is not valid base64]';
    } else if (!SHOWN_TYPES.includes(mime)) {
      image = { index, mimeType: mime, bytes: decoded.length, notStored: 'type' };
      note = `[image not stored by MCPier: ${mime} is not shown]`;
    } else if (full || used + decoded.length > CALL_IMAGE_LIMIT_BYTES) {
      // Once one image does not fit, none after it is kept: what is kept is a run from the first.
      full = true;
      image = { index, mimeType: mime, bytes: decoded.length, notStored: 'over_limit' };
      note = `[image not stored by MCPier: ${formatImageSize(decoded.length)}, over the 2 MB per call limit]`;
    } else {
      used += decoded.length;
      image = { index, mimeType: mime, bytes: decoded.length, data: decoded };
      note = `[image kept apart by MCPier: ${formatImageSize(decoded.length)}]`;
    }
    images.push(image);
    return { ...(block as Record<string, unknown>), data: note };
  });
  if (images.length === 0) return { result, images };
  return { result: { ...(result as Record<string, unknown>), content: blocks }, images };
}
