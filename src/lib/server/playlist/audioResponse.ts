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
//==============================================================================

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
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

  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (!m || (m[1] === '' && m[2] === '')) {
    headers['content-length'] = String(size);
    return new Response(toWeb(file, 0, size - 1), { status: 200, headers });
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
  return new Response(toWeb(file, start, end), { status: 206, headers });
}

function toWeb(file: string, start: number, end: number): ReadableStream {
  if (end < start) return new ReadableStream({ start: (c) => c.close() }); // empty file
  return Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
}
