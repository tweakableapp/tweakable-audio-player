// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// Unit tests for the HLS proxy (hlsProxy.ts) and the HLS link check (isHlsUrl).
// The downloads themselves need the network, so only the link check, the
// playlist rewriting and the playlist check are tested here.
//==============================================================================

import { describe, expect, it } from 'vitest';
import { isHlsUrl } from '../../common/hls';
import { isPlaylistResponse, proxyUrl, rewritePlaylist } from './hlsProxy';

describe('isHlsUrl', () => {
  it('spots .m3u8 links by their path', () => {
    expect(isHlsUrl('https://example.com/live/master.m3u8')).toBe(true);
    expect(isHlsUrl('https://example.com/live/MASTER.M3U8?token=1')).toBe(true);
    expect(isHlsUrl('https://example.com/radio.m3u')).toBe(false);
    expect(isHlsUrl('not a url')).toBe(false);
  });
});

describe('rewritePlaylist', () => {
  const base = 'https://cdn.example.com/hls/live/1/master.m3u8';
  const rw = (u: string) => proxyUrl(7, u);

  it('rewrites relative and absolute URI lines, keeps tags and blank lines', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=96000,CODECS="mp4a.40.2"',
      'adaptive_96/chunklist.m3u8',
      '',
      '#EXTINF:6.0,',
      'https://other.example.com/seg1.aac',
    ].join('\n');
    const out = rewritePlaylist(text, base, rw).split('\n');
    expect(out[0]).toBe('#EXTM3U');
    expect(out[1]).toBe('#EXT-X-STREAM-INF:BANDWIDTH=96000,CODECS="mp4a.40.2"');
    expect(out[2]).toBe(rw('https://cdn.example.com/hls/live/1/adaptive_96/chunklist.m3u8'));
    expect(out[3]).toBe('');
    expect(out[5]).toBe(rw('https://other.example.com/seg1.aac'));
  });

  it('rewrites URI="..." attributes in tags', () => {
    const out = rewritePlaylist('#EXT-X-KEY:METHOD=AES-128,URI="key.bin",IV=0x1', base, rw);
    expect(out).toBe(
      `#EXT-X-KEY:METHOD=AES-128,URI="${rw('https://cdn.example.com/hls/live/1/key.bin')}",IV=0x1`,
    );
  });
});

describe('isPlaylistResponse', () => {
  it('tells a playlist by its type or its path', () => {
    expect(isPlaylistResponse('https://example.com/a', 'application/vnd.apple.mpegurl')).toBe(true);
    expect(isPlaylistResponse('https://example.com/a.m3u8', '')).toBe(true);
    expect(isPlaylistResponse('https://example.com/seg.aac', 'audio/aac')).toBe(false);
  });
});
