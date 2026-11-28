// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// hls.ts - HLS streams (".m3u8": a playlist of short audio segments, refreshed
// while it is live), as some radios publish them. Chromium's <audio> can't play
// them by itself: the Player plays them with hls.js, through the backend
// (/api/playlist/<id>/hls, see hlsProxy.ts).
//==============================================================================

/**
 * Whether `url` is an HLS stream (its path ends with ".m3u8").
 */
export function isHlsUrl(url: string): boolean {
  try {
    return /\.m3u8$/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}
