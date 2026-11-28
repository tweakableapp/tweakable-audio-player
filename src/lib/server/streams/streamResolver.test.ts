// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// Unit tests for reading radio playlist files (.pls / .m3u) -
// streamResolver.ts. The download itself needs the network, so only the parsing
// and the URL check are tested here.
//==============================================================================

import { describe, expect, it } from 'vitest';
import { isPlaylistUrl, parsePlaylist } from './streamResolver';

describe('isPlaylistUrl', () => {
  it('spots .pls and .m3u links by their path, not HLS (.m3u8) or plain streams', () => {
    expect(isPlaylistUrl('https://somafm.com/dz2130.pls')).toBe(true);
    expect(isPlaylistUrl('http://example.com/radio.M3U?session=1')).toBe(true);
    expect(isPlaylistUrl('https://example.com/live.m3u8')).toBe(false);
    expect(isPlaylistUrl('https://ice4.somafm.com/dronezone-128-aac')).toBe(false);
    expect(isPlaylistUrl('not a url')).toBe(false);
  });
});

describe('parsePlaylist', () => {
  it('reads a .pls: the File entries in their number order', () => {
    const pls = [
      '[playlist]',
      'numberofentries=3',
      'File2=https://ice2.somafm.com/dronezone-128-mp3',
      'Title2=SomaFM: Drone Zone (#2)',
      'File1=https://ice1.somafm.com/dronezone-128-mp3',
      'Title1=SomaFM: Drone Zone (#1)',
      'File3=not-a-web-address',
      'Length1=-1',
      'Version=2',
    ].join('\r\n');
    expect(parsePlaylist(pls)).toEqual([
      'https://ice1.somafm.com/dronezone-128-mp3',
      'https://ice2.somafm.com/dronezone-128-mp3',
    ]);
  });

  it('reads an .m3u: the address lines, skipping comments', () => {
    const m3u = [
      '#EXTM3U',
      '#EXTINF:-1,Example Radio',
      'http://stream.example.com:8000/live',
      '',
      'https://backup.example.com/live',
    ].join('\n');
    expect(parsePlaylist(m3u)).toEqual([
      'http://stream.example.com:8000/live',
      'https://backup.example.com/live',
    ]);
  });

  it('finds nothing in an empty or unrelated file', () => {
    expect(parsePlaylist('')).toEqual([]);
    expect(parsePlaylist('<html>Not found</html>')).toEqual([]);
  });
});
