// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// id3.ts - finding and removing a file's ID3 tags, without any library.
//
// ID3 tags sit at the edges of a file, around the audio:
//   - ID3v2 at the START: a 10-byte header ("ID3", version, flags, a 4-byte
//     "synchsafe" size: 7 bits per byte), its frames, and an optional 10-byte
//     footer (flag 0x10). Several may follow each other (a file tagged by
//     different tools).
//   - ID3v1 at the END: the last 128 bytes, starting with "TAG".
//   - (rarely) an ID3v2 appended at the END, found by its footer ("3DI").
// Removing them = keeping only the bytes between them. The file is rewritten
// through a temporary copy in the same folder, then renamed over the original,
// so a failure never leaves it half written.
//==============================================================================

import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, open, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

/**
 * Where the audio is, between the ID3 tags: bytes [start, end) of a `size`-byte
 * file.
 */
export interface Id3Bounds {
  start: number;
  end: number;
  size: number;
}

const synchsafe = (b: Buffer, at: number) =>
  ((b[at] & 0x7f) << 21) |
  ((b[at + 1] & 0x7f) << 14) |
  ((b[at + 2] & 0x7f) << 7) |
  (b[at + 3] & 0x7f);

/**
 * An ID3v2 header ("ID3") or footer ("3DI") at the start of `b`.
 */
function isId3v2(b: Buffer, magic: 'ID3' | '3DI') {
  return (
    b.length >= 10 &&
    b.toString('latin1', 0, 3) === magic &&
    b[3] >= 2 &&
    b[3] <= 4 &&
    b[4] !== 0xff &&
    [6, 7, 8, 9].every((i) => b[i] < 0x80)
  );
}

/**
 * Where the file's audio is, between its ID3 tags (start 0 and end = size when
 * it has none).
 */
export async function findId3(file: string): Promise<Id3Bounds> {
  const fh = await open(file, 'r');
  try {
    const { size } = await fh.stat();
    const read = async (pos: number, length: number) => {
      const buf = Buffer.alloc(length);
      const { bytesRead } = await fh.read(buf, 0, length, pos);
      return buf.subarray(0, bytesRead);
    };
    let start = 0;
    for (;;) {
      const header = await read(start, 10);
      if (!isId3v2(header, 'ID3')) break;
      const length = 10 + synchsafe(header, 6) + (header[5] & 0x10 ? 10 : 0);
      if (start + length > size) break; // a broken size: leave it alone
      start += length;
    }
    let end = size;
    for (;;) {
      if (end - start >= 128 && (await read(end - 128, 3)).toString('latin1') === 'TAG') {
        end -= 128;
        continue;
      }
      if (end - start >= 10) {
        const footer = await read(end - 10, 10);
        if (isId3v2(footer, '3DI')) {
          const length = 20 + synchsafe(footer, 6);
          if (end - length >= start) {
            end -= length;
            continue;
          }
        }
      }
      break;
    }
    return { start, end, size };
  } finally {
    await fh.close();
  }
}

/**
 * Whether `bounds` leave out some tags (something to remove).
 */
export const hasId3 = (b: Id3Bounds) => b.start > 0 || b.end < b.size;

/**
 * Remove the file's ID3 tags (rewrites it). Returns false if it has none.
 */
export async function removeId3(file: string): Promise<boolean> {
  const bounds = await findId3(file);
  if (!hasId3(bounds)) return false;
  if (bounds.end <= bounds.start) throw new Error('Nothing but tags in this file');
  const { mode } = await stat(file);
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.untagged-${process.pid}.tmp`);
  try {
    await pipeline(
      createReadStream(file, { start: bounds.start, end: bounds.end - 1 }),
      createWriteStream(tmp, { flags: 'wx' }),
    );
    await chmod(tmp, mode);
    await rename(tmp, file);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
  return true;
}
