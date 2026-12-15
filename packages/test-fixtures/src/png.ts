// A real PNG of any size, for the image tests (change 009): an RGB gradient, padded with a
// private ancillary chunk ("mcPd") to reach a size. Decoders skip unknown ancillary chunks, so
// the file stays a valid image whatever its padding.
import { crc32, deflateSync } from 'node:zlib';

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

/** A `width` × `height` gradient PNG, `padBytes` bytes larger than it would be (plus the chunk's 12). */
export function makePng(width: number, height: number, padBytes = 0): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    for (let x = 0; x < width; x++) {
      rows[row + 1 + x * 3] = Math.round((x / Math.max(1, width - 1)) * 255);
      rows[row + 2 + x * 3] = Math.round((y / Math.max(1, height - 1)) * 255);
      rows[row + 3 + x * 3] = 160;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    ...(padBytes > 0 ? [chunk('mcPd', Buffer.alloc(padBytes, 0x2a))] : []),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A PNG of about `bytes` bytes in all (64 × 48 px, padded); never smaller than the bare image. */
export function pngOfSize(bytes: number): Buffer {
  const bare = makePng(64, 48);
  return bytes > bare.length + 12 ? makePng(64, 48, bytes - bare.length - 12) : bare;
}
