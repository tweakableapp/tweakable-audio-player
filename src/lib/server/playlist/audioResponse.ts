// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// audioResponse.ts - an audio file as an HTTP response the <audio> element can
// SEEK in.
//
// The element asks for byte ranges ("Range: bytes=START-END") when the user
// moves the progress bar; answering them (206 Partial Content) is what makes
// seeking work - and what keeps a long file from being read whole before it
// starts. The file is streamed from disk, never buffered.
//
// A FLAC file's embedded pictures (album art) are served as padding: Chromium
// refuses to open a FLAC whose PICTURE block is malformed (an empty MIME type,
// a picture type past 20, no image data, a wrong length - all seen in files
// from real taggers), and an audio file must never fail to play because of its
// album art. Only the block's type byte changes (same size, so byte ranges are
// unchanged), and only in what is sent: the file on disk is never touched, and
// the art shown still comes from it (coverService.ts). MP3 and Ogg files with
// broken art play as they are.
//==============================================================================

import { createReadStream } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

const TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
};

/**
 * The file at `file` (or the range of it asked for in `range`); 404 if it can't
 * be read.
 */
export async function audioResponse(file: string, range: string | null): Promise<Response> {
  let size: number;
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error('not a file');
    size = info.size;
  } catch {
    return new Response('File not found', { status: 404 });
  }
  const headers: Record<string, string> = {
    'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'accept-ranges': 'bytes',
    'cache-control': 'no-store',
  };

  const patches =
    path.extname(file).toLowerCase() === '.flac' ? await flacPicturePatches(file) : [];

  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (!m || (m[1] === '' && m[2] === '')) {
    headers['content-length'] = String(size);
    return new Response(toWeb(file, 0, size - 1, patches), { status: 200, headers });
  }
  // "bytes=START-", "bytes=START-END" or "bytes=-SUFFIX_LENGTH" (the last N
  // bytes).
  let start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
  let end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  }
  start = Math.max(0, start);
  end = Math.max(start, end);
  headers['content-range'] = `bytes ${start}-${end}/${size}`;
  headers['content-length'] = String(end - start + 1);
  return new Response(toWeb(file, start, end, patches), { status: 206, headers });
}

/**
 * A byte to send in place of the file's own.
 */
interface Patch {
  /**
   * Its offset in the file.
   */
  at: number;
  /**
   * The byte sent there.
   */
  byte: number;
}

/**
 * FLAC metadata block types.
 */
const FLAC_PADDING = 1;
const FLAC_PICTURE = 6;

/**
 * The patches that turn each PICTURE block of the FLAC file at `file` into a
 * PADDING block (its "last block" bit kept). None when the file is not a FLAC
 * file, or can't be read: it is then sent as it is.
 */
async function flacPicturePatches(file: string): Promise<Patch[]> {
  const patches: Patch[] = [];
  let fh;
  try {
    fh = await open(file, 'r');
    const { size } = await fh.stat();
    const buf = Buffer.alloc(10);
    const read = async (at: number, length: number) =>
      (await fh!.read(buf, 0, length, at)).bytesRead === length;

    // An ID3v2 tag some taggers put before the "fLaC" marker: skipped.
    let pos = 0;
    if ((await read(0, 10)) && buf.toString('latin1', 0, 3) === 'ID3') {
      const tagSize = (buf[6] << 21) | (buf[7] << 14) | (buf[8] << 7) | buf[9];
      pos = 10 + tagSize + (buf[5] & 0x10 ? 10 : 0); // + its footer
    }
    if (!(await read(pos, 4)) || buf.toString('latin1', 0, 4) !== 'fLaC') return [];
    pos += 4;

    // Each block: 1 byte (last-block bit + type), 3 bytes of length, the data.
    for (;;) {
      if (pos + 4 > size || !(await read(pos, 4))) break;
      const last = buf[0] & 0x80;
      if ((buf[0] & 0x7f) === FLAC_PICTURE) patches.push({ at: pos, byte: last | FLAC_PADDING });
      if (last) break;
      pos += 4 + buf.readUIntBE(1, 3);
    }
  } catch {
    return [];
  } finally {
    await fh?.close();
  }
  return patches;
}

function toWeb(file: string, start: number, end: number, patches: Patch[]): ReadableStream {
  if (end < start) return new ReadableStream({ start: (c) => c.close() }); // empty file
  const stream = createReadStream(file, { start, end });
  const inRange = patches.filter((p) => p.at >= start && p.at <= end);
  if (inRange.length === 0) return Readable.toWeb(stream) as ReadableStream;
  return Readable.toWeb(Readable.from(patched(stream, start, inRange))) as ReadableStream;
}

/**
 * The chunks of `stream` (the file read from offset `start`), with the
 * `patches` applied.
 */
async function* patched(stream: Readable, start: number, patches: Patch[]) {
  let at = start;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    let out = chunk;
    for (const p of patches) {
      if (p.at >= at && p.at < at + chunk.length) {
        if (out === chunk) out = Buffer.from(chunk); // a copy: never the stream's own buffer
        out[p.at - at] = p.byte;
      }
    }
    at += chunk.length;
    yield out;
  }
}
