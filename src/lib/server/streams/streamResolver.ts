// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// streamResolver.ts - the actual audio address(es) behind a stream's URL.
//
// Many radios publish a PLAYLIST FILE rather than the stream itself: a ".pls"
// (e.g. https://radio.example.com/live.pls) or ".m3u" that lists one or more
// stream addresses - often several mirror servers of the same radio. An <audio>
// element can't play such a file, so it is read here and its addresses are
// returned, in the file's order; a plain stream URL is returned as is. (".m3u8"
// is NOT one of these: it is HLS, a different kind of stream.)
//==============================================================================

/**
 * How long one playlist download may take.
 */
const TIMEOUT_MS = 8000;
/**
 * A playlist file is a few lines; anything bigger is not one.
 */
const MAX_BYTES = 64 * 1024;
/**
 * A playlist may point to another playlist; follow at most this many levels.
 */
const MAX_DEPTH = 2;
/**
 * Resolved addresses are reused this long (a radio's playlist rarely changes).
 */
const CACHE_MS = 5 * 60 * 1000;

/**
 * Whether `url` names a playlist file (.pls or .m3u), judging by its path.
 */
export function isPlaylistUrl(url: string): boolean {
  try {
    return /\.(pls|m3u)$/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

const isWebUrl = (s: string) => /^https?:\/\//i.test(s);

/**
 * The stream addresses listed in a .pls or .m3u file's text, in order.
 */
export function parsePlaylist(text: string): string[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  if (lines.some((l) => /^\[playlist\]$/i.test(l))) {
    // PLS: "File1=http://...", "File2=..." - in their number's order.
    const files: [number, string][] = [];
    for (const line of lines) {
      const m = /^File(\d+)\s*=\s*(.+)$/i.exec(line);
      if (m && isWebUrl(m[2].trim())) files.push([Number(m[1]), m[2].trim()]);
    }
    return files.sort((a, b) => a[0] - b[0]).map(([, url]) => url);
  }
  // M3U: one address per line; "#..." lines are comments / info.
  return lines.filter((l) => l && !l.startsWith('#') && isWebUrl(l));
}

async function download(url: string): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'User-Agent': 'TweakableAudioPlayer/1.0' },
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  // Read at most MAX_BYTES: never swallow a real audio stream by mistake.
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  await reader.cancel().catch(() => {});
  return Buffer.concat(chunks).toString('utf8');
}

async function resolve(url: string, depth: number): Promise<string[]> {
  if (!isPlaylistUrl(url) || depth >= MAX_DEPTH) return [url];
  const out: string[] = [];
  for (const entry of parsePlaylist(await download(url))) {
    for (const u of await resolve(entry, depth + 1).catch(() => [])) {
      if (!out.includes(u)) out.push(u);
    }
  }
  return out;
}

const cache = new Map<string, { at: number; urls: Promise<string[]> }>();

/**
 * The audio addresses to try for a stream's URL, best first: the URL itself for
 * a plain stream, the addresses listed in it for a .pls / .m3u. Empty if a
 * playlist could not be read or lists none. Cached a few minutes per URL.
 */
export function streamCandidates(url: string): Promise<string[]> {
  const now = Date.now();
  for (const [key, entry] of cache) if (now - entry.at > CACHE_MS) cache.delete(key);
  const hit = cache.get(url);
  if (hit) return hit.urls;
  const urls = resolve(url, 0).catch(() => [] as string[]);
  // A failed lookup is not kept: the next try downloads the playlist again.
  void urls.then((list) => {
    if (!list.length) cache.delete(url);
  });
  cache.set(url, { at: now, urls });
  return urls;
}
