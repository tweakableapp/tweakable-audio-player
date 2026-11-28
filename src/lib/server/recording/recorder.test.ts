// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// Unit tests for recorder.ts's naming of the recorded files (the recording
// itself needs a live stream to connect to).
//==============================================================================

import { describe, expect, it } from 'vitest';
import { extensionFor, fileNameFor } from './recorder';

describe('recorder file names', () => {
  it('names a recording after the stream and when it started', () => {
    const at = new Date(2026, 9, 11, 8, 5, 3);
    expect(fileNameFor('SomaFM: Drone Zone', at, '.mp3')).toBe(
      'SomaFM_ Drone Zone - 2026-10-11 08-05-03.mp3',
    );
    expect(fileNameFor('  a/b\\c  ', at, '.ogg')).toBe('a_b_c - 2026-10-11 08-05-03.ogg');
    expect(fileNameFor('...', at, '.aac')).toBe('Stream - 2026-10-11 08-05-03.aac');
    expect(fileNameFor('AC/DC - Back In Black', at, '.mp3')).toBe(
      'AC_DC - Back In Black - 2026-10-11 08-05-03.mp3',
    );
  });

  it("picks the extension from the stream's content type", () => {
    expect(extensionFor('audio/mpeg', 'https://example.com/live')).toBe('.mp3');
    expect(extensionFor('audio/aacp; charset=x', 'https://example.com/live')).toBe('.aac');
    expect(extensionFor('application/ogg', 'https://example.com/live')).toBe('.ogg');
    expect(extensionFor(undefined, 'https://example.com/radio.opus')).toBe('.opus');
    expect(extensionFor('application/octet-stream', 'https://example.com/live')).toBe('.audio');
    expect(extensionFor('text/html', 'https://example.com/radio.mp3')).toBe('');
  });
});
