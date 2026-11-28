// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// Unit tests for reading an online radio's current title from its stream
// (icyMetadata.ts): the block parser fed in awkward chunk sizes, and a fake
// Icecast server on 127.0.0.1 for the whole lookup (headers, redirect, a server
// that sends no titles).
//==============================================================================

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { fetchStreamTitle, parseStreamTitle, readIcyTitle } from './icyMetadata';

/**
 * A metadata block: its length byte (in 16-byte units) then the text,
 * zero-padded.
 */
function metaBlock(text: string): Buffer {
  const bytes = Buffer.from(text, 'utf8');
  const len = Math.ceil(bytes.length / 16);
  const block = Buffer.alloc(1 + len * 16);
  block[0] = len;
  bytes.copy(block, 1);
  return block;
}

/**
 * `body` cut into chunks of `size` bytes, as a network would deliver it.
 */
async function* chunked(body: Buffer, size: number) {
  for (let i = 0; i < body.length; i += size) yield body.subarray(i, i + size);
}

const METAINT = 32;
const audio = (n = METAINT) => Buffer.alloc(n, 0xaa);

describe('parseStreamTitle', () => {
  it('reads the title, apostrophes included', () => {
    expect(parseStreamTitle("StreamTitle='Robert Rich - Seascape';StreamUrl='';")).toBe(
      'Robert Rich - Seascape',
    );
    expect(parseStreamTitle("StreamTitle='Don't Stop';")).toBe("Don't Stop");
    expect(parseStreamTitle("StreamTitle='';")).toBeNull();
    expect(parseStreamTitle('nothing')).toBeNull();
  });
});

describe('readIcyTitle', () => {
  const body = Buffer.concat([
    audio(),
    Buffer.from([0]), // an empty block: no title this time
    audio(),
    metaBlock("StreamTitle='Stars of the Lid - Requiem';"),
    audio(),
  ]);

  it.each([1, 7, 33, 1000])('finds the title in %i-byte chunks', async (size) => {
    expect(await readIcyTitle(chunked(body, size), METAINT)).toBe('Stars of the Lid - Requiem');
  });

  it('decodes UTF-8, and Latin-1 from older servers', async () => {
    const utf8 = Buffer.concat([audio(), metaBlock("StreamTitle='Björk - Jóga';")]);
    expect(await readIcyTitle(chunked(utf8, 10), METAINT)).toBe('Björk - Jóga');
    const text = Buffer.from("StreamTitle='Björk - Jóga';", 'latin1');
    const block = Buffer.alloc(1 + 32);
    block[0] = 2;
    text.copy(block, 1);
    expect(await readIcyTitle(chunked(Buffer.concat([audio(), block]), 10), METAINT)).toBe(
      'Björk - Jóga',
    );
  });

  it('gives up after a few blocks without a title', async () => {
    const silent = Buffer.concat([audio(), Buffer.from([0]), audio(), Buffer.from([0])]);
    const many = Buffer.concat([
      silent,
      audio(),
      Buffer.from([0]),
      audio(),
      metaBlock("StreamTitle='Late';"),
    ]);
    expect(await readIcyTitle(chunked(many, 5), METAINT)).toBeNull();
    expect(await readIcyTitle(chunked(audio(10), 5), METAINT)).toBeNull(); // stream ended
  });

  it('waits through a pre-roll ad (a block with an empty title) for the real title', async () => {
    const empties = Array.from({ length: 10 }, () => [audio(), Buffer.from([0])]).flat();
    const ad = Buffer.concat([
      audio(),
      metaBlock("StreamTitle='';StreamUrl='';adw_ad='true';insertionType='preroll';"),
      ...empties,
      audio(),
      metaBlock("StreamTitle='TV on the Radio - Trouble';StreamUrl='Seeds';"),
    ]);
    expect(await readIcyTitle(chunked(ad, 7), METAINT)).toBe('TV on the Radio - Trouble');
  });
});

describe('fetchStreamTitle (fake Icecast server)', () => {
  let server: http.Server;
  let base = '';
  let canListen = true; // false where local connections are not allowed (a sandbox)

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/moved') {
        res.writeHead(302, { location: '/live' });
        return res.end();
      }
      if (req.url === '/plain' || req.headers['icy-metadata'] !== '1') {
        res.writeHead(200, { 'content-type': 'audio/aac' });
        return res.end(audio(100));
      }
      res.writeHead(200, { 'content-type': 'audio/aac', 'icy-metaint': String(METAINT) });
      res.write(audio());
      res.write(metaBlock("StreamTitle='Robert Rich - Seascape';"));
      // Keep streaming, like a radio: the client must hang up by itself.
      const timer = setInterval(() => res.write(audio()), 50);
      res.on('close', () => clearInterval(timer));
    });
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolve());
      });
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      // Can we connect to it? (A sandbox may forbid it: then these tests are
      // skipped.)
      await new Promise<void>((resolve, reject) => {
        http
          .get(`${base}/plain`, (res) => {
            res.resume();
            res.on('end', () => resolve());
          })
          .on('error', reject);
      });
    } catch {
      canListen = false;
    }
  });

  afterAll(() => {
    server.closeAllConnections?.();
    server.close();
  });

  it('reads the title, following a redirect, then hangs up', async () => {
    if (!canListen) return;
    expect(await fetchStreamTitle(`${base}/live`)).toBe('Robert Rich - Seascape');
    expect(await fetchStreamTitle(`${base}/moved`)).toBe('Robert Rich - Seascape');
  });

  it('answers null for a server that sends no titles, or none at all', async () => {
    if (!canListen) return;
    expect(await fetchStreamTitle(`${base}/plain`)).toBeNull();
    expect(await fetchStreamTitle('http://127.0.0.1:1/nothing-here')).toBeNull();
    expect(await fetchStreamTitle('not a url')).toBeNull();
  });
});
