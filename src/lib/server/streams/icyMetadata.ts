// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// icyMetadata.ts - what an online radio is playing right now ("Artist -
// Title"), read from the stream itself.
//
// Icecast / SHOUTcast servers send the current title INSIDE the audio, but only
// to a client that asks for it (request header "Icy-MetaData: 1"). The server
// then answers with "icy-metaint: N": after every N bytes of audio comes one
// length byte L, then L * 16 bytes of text such as "StreamTitle='<artist> -
// <title>';". A browser's <audio> element never asks, so the page can't see it;
// this backend opens its own short connection to the stream, reads up to the
// first title, and hangs up (about one block: ~16 KB, a second of audio at 128
// kbps).
//
// Some radios (often those whose ads are inserted by an ad service) start each
// new connection with a pre-roll ad: a first block with an EMPTY title (and ad
// details), then empty blocks until the ad ends and the real title comes,
// ~10-15 s later. Such a block means "a title comes later", so the lookup keeps
// listening for it, up to LOOKUP_MAX_MS.
//==============================================================================

import http from 'node:http';
import https from 'node:https';

/**
 * How long one lookup may wait for the server without receiving anything.
 */
const TIMEOUT_MS = 8000;
/**
 * How long one lookup may take in all (waiting through a pre-roll ad included).
 */
const LOOKUP_MAX_MS = 30000;
/**
 * Empty metadata blocks (no title sent) to skip before giving up - unless a
 * title is coming.
 */
const MAX_BLOCKS = 3;
const MAX_REDIRECTS = 5;

/**
 * The title in a metadata block ("StreamTitle='...';"), or null if it has none.
 */
export function parseStreamTitle(meta: string): string | null {
  const m = /StreamTitle='(.*?)';/s.exec(meta);
  const title = m?.[1].trim();
  return title ? title : null;
}

/**
 * Text of a metadata block: UTF-8, or Latin-1 for the servers that send that.
 */
function decodeMeta(bytes: Buffer): string {
  const text = bytes.toString('utf8').replace(/\0+$/, '');
  return text.includes('�') ? bytes.toString('latin1').replace(/\0+$/, '') : text;
}

/**
 * Reads an ICY stream's body (audio interleaved with metadata every `metaint`
 * bytes) up to the first block that carries a title. Resolves to that title, or
 * null if none came in MAX_BLOCKS - except after a block with text but an empty
 * title (a pre-roll ad): then it reads on until the title comes or the body
 * ends (the caller bounds the time).
 */
export async function readIcyTitle(
  body: AsyncIterable<Buffer>,
  metaint: number,
): Promise<string | null> {
  let audioLeft = metaint; // audio bytes before the next metadata block
  let metaLeft = -1; // -1: expecting the length byte; else metadata bytes still to read
  let meta: Buffer[] = [];
  let blocks = 0;
  let titleComing = false;
  for await (const chunk of body) {
    let i = 0;
    while (i < chunk.length) {
      if (audioLeft > 0) {
        const skip = Math.min(audioLeft, chunk.length - i);
        audioLeft -= skip;
        i += skip;
      } else if (metaLeft < 0) {
        metaLeft = chunk[i++] * 16;
        meta = [];
        if (metaLeft === 0) {
          // An empty block: the title did not change (or the server has none).
          if (++blocks >= MAX_BLOCKS && !titleComing) return null;
          metaLeft = -1;
          audioLeft = metaint;
        }
      } else {
        const take = Math.min(metaLeft, chunk.length - i);
        meta.push(chunk.subarray(i, i + take));
        metaLeft -= take;
        i += take;
        if (metaLeft === 0) {
          const title = parseStreamTitle(decodeMeta(Buffer.concat(meta)));
          if (title) return title;
          titleComing = true;
          metaLeft = -1;
          audioLeft = metaint;
        }
      }
    }
  }
  return null;
}

/**
 * What the stream at `url` is playing now, or null (no title sent, offline, too
 * slow...).
 */
export function fetchStreamTitle(url: string, redirects = 0): Promise<string | null> {
  return new Promise((resolve) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return resolve(null);
    }
    const lib = u.protocol === 'https:' ? https : u.protocol === 'http:' ? http : null;
    if (!lib) return resolve(null);

    const req = lib.get(
      u,
      { headers: { 'Icy-MetaData': '1', 'User-Agent': 'TweakableAudioPlayer/1.0' } },
      (res) => {
        const status = res.statusCode ?? 0;
        const location = res.headers.location;
        if (status >= 300 && status < 400 && location && redirects < MAX_REDIRECTS) {
          res.resume();
          req.destroy();
          resolve(fetchStreamTitle(new URL(location, u).toString(), redirects + 1));
          return;
        }
        const metaint = Number(res.headers['icy-metaint']);
        if (status !== 200 || !Number.isInteger(metaint) || metaint <= 0) {
          // The server sends no titles (or refused): nothing to read.
          req.destroy();
          resolve(null);
          return;
        }
        readIcyTitle(res, metaint)
          .then(resolve, () => resolve(null))
          .finally(() => req.destroy());
      },
    );
    const giveUp = () => {
      req.destroy();
      resolve(null);
    };
    req.setTimeout(TIMEOUT_MS, giveUp);
    const deadline = setTimeout(giveUp, LOOKUP_MAX_MS);
    req.on('close', () => clearTimeout(deadline));
    req.on('error', () => resolve(null));
  });
}

/**
 * Lookups of the same stream while one is under way, or within a few seconds
 * after it (a recording starting while the Player asks, a quick pause / play),
 * share its connection and answer.
 */
const CACHE_MS = 5000;
/**
 * `done`: when the lookup finished (null while it is under way).
 */
const cache = new Map<string, { done: number | null; title: Promise<string | null> }>();

/**
 * fetchStreamTitle, shared while under way and for a few seconds after, per
 * stream.
 */
export function nowPlaying(url: string): Promise<string | null> {
  const now = Date.now();
  for (const [key, entry] of cache) {
    if (entry.done !== null && now - entry.done > CACHE_MS) cache.delete(key);
  }
  const hit = cache.get(url);
  if (hit) return hit.title;
  const entry = { done: null as number | null, title: fetchStreamTitle(url) };
  void entry.title.finally(() => (entry.done = Date.now()));
  cache.set(url, entry);
  return entry.title;
}
