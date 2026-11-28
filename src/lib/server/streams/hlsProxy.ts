// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// hlsProxy.ts - plays an HLS stream (see $lib/common/hls.ts) through the
// backend, for the Player's hls.js: its playlists and audio segments are
// fetched here and handed back, so the radio's server never has to allow the
// app's page (CORS) - most only allow their own web player.
//
// A playlist's addresses (sub-playlists, segments, keys) are rewritten to come
// back through /api/playlist/<id>/hls?u=<address>. Only the stream's own host,
// and the hosts its playlists point to, are fetched - this is not a way to make
// the app connect to any address.
//==============================================================================

/**
 * How long one playlist / segment download may take (a segment is a few seconds
 * of audio).
 */
const TIMEOUT_MS = 30000;
/**
 * A playlist is a few KB; anything bigger is not one.
 */
const MAX_PLAYLIST_BYTES = 1024 * 1024;

/**
 * The address a playlist's URI goes through: the proxy, for playlist item
 * `itemId`.
 */
export const proxyUrl = (itemId: number, url: string) =>
  `/api/playlist/${itemId}/hls?u=${encodeURIComponent(url)}`;

/**
 * A playlist's text with every address in it (resolved against `base`) passed
 * to `rewrite`: the URI lines, and the URI="..." attributes of tags
 * (#EXT-X-KEY, #EXT-X-MAP, #EXT-X-MEDIA...).
 */
export function rewritePlaylist(
  text: string,
  base: string,
  rewrite: (absoluteUrl: string) => string,
): string {
  const resolve = (uri: string) => {
    try {
      return rewrite(new URL(uri, base).toString());
    } catch {
      return uri;
    }
  };
  return text
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith('#'))
        return line.replace(/URI="([^"]*)"/g, (_, uri) => `URI="${resolve(uri)}"`);
      return resolve(t);
    })
    .join('\n');
}

/**
 * Whether an upstream answer is a playlist (rather than an audio segment).
 */
export function isPlaylistResponse(url: string, contentType: string): boolean {
  return /mpegurl/i.test(contentType) || /\.m3u8$/i.test(safePath(url));
}

function safePath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

/**
 * The hosts each playlist item may fetch from: its stream's host, plus those
 * its playlists named.
 */
const allowedHosts = new Map<number, Set<string>>();

function hostsOf(itemId: number, source: string): Set<string> {
  let hosts = allowedHosts.get(itemId);
  if (!hosts) {
    hosts = new Set([new URL(source).host]);
    allowedHosts.set(itemId, hosts);
  }
  return hosts;
}

/**
 * Fetch `target` (default: the stream's own URL) for playlist item `itemId`
 * whose stream URL is `source`: a playlist comes back rewritten, a segment as
 * is. `range` is passed on (byte ranges).
 */
export async function proxyHls(
  itemId: number,
  source: string,
  target: string | null,
  range: string | null,
): Promise<Response> {
  const hosts = hostsOf(itemId, source);
  const url = new URL(target ?? source);
  if (!/^https?:$/.test(url.protocol) || !hosts.has(url.host)) {
    return new Response('Address not part of this stream', { status: 403 });
  }
  const upstream = await fetch(url, {
    headers: { 'User-Agent': 'TweakableAudioPlayer/1.0', ...(range ? { Range: range } : {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const finalUrl = upstream.url || url.toString();
  hosts.add(new URL(finalUrl).host);
  const contentType = upstream.headers.get('content-type') ?? '';
  const headers: Record<string, string> = { 'cache-control': 'no-store' };
  if (!upstream.ok) {
    void upstream.body?.cancel();
    return new Response(null, { status: upstream.status, headers });
  }

  if (isPlaylistResponse(finalUrl, contentType)) {
    const text = await upstream.text();
    if (text.length > MAX_PLAYLIST_BYTES) return new Response('Playlist too big', { status: 502 });
    const body = rewritePlaylist(text, finalUrl, (abs) => {
      try {
        const u = new URL(abs);
        if (/^https?:$/.test(u.protocol)) hosts.add(u.host);
      } catch {
        /* left as is by rewritePlaylist */
      }
      return proxyUrl(itemId, abs);
    });
    headers['content-type'] = 'application/vnd.apple.mpegurl';
    return new Response(body, { status: 200, headers });
  }

  if (contentType) headers['content-type'] = contentType;
  const contentRange = upstream.headers.get('content-range');
  if (contentRange) headers['content-range'] = contentRange;
  return new Response(upstream.body, { status: upstream.status, headers });
}
