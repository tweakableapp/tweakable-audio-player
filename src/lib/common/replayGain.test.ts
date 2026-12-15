// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// Unit tests for replayGain.ts: which gain applies in each mode, the volume
// factor, the settings' clean-up and how a gain is shown.
//==============================================================================

import { describe, expect, it } from 'vitest';

import { formatDb, replayGainDb, replayGainFactor, sanitizeReplayGainSettings } from './replayGain';

const both = { trackGain: -6, albumGain: -8 };
const trackOnly = { trackGain: -6, albumGain: null };
const albumOnly = { trackGain: null, albumGain: -8 };
const none = { trackGain: null, albumGain: null };

describe('replayGainDb', () => {
  it('picks the mode gain, falls back on the other one, adds the pre-amp', () => {
    expect(replayGainDb(both, { mode: 'track', preamp: 0 })).toBe(-6);
    expect(replayGainDb(both, { mode: 'album', preamp: 2 })).toBe(-6);
    expect(replayGainDb(trackOnly, { mode: 'album', preamp: 0 })).toBe(-6);
    expect(replayGainDb(albumOnly, { mode: 'track', preamp: 0 })).toBe(-8);
  });

  it('applies nothing when off, untagged or unknown (pre-amp included)', () => {
    expect(replayGainDb(both, { mode: 'off', preamp: 5 })).toBeNull();
    expect(replayGainDb(none, { mode: 'track', preamp: 5 })).toBeNull();
    expect(replayGainDb(null, { mode: 'track', preamp: 5 })).toBeNull();
  });
});

describe('replayGainFactor', () => {
  it('turns dB into an amplitude ratio, 1 when nothing applies', () => {
    expect(replayGainFactor(both, { mode: 'track', preamp: 0 })).toBeCloseTo(0.501, 3);
    expect(
      replayGainFactor({ trackGain: 6, albumGain: null }, { mode: 'track', preamp: 0 }),
    ).toBeCloseTo(1.995, 3);
    expect(replayGainFactor(both, { mode: 'off', preamp: 0 })).toBe(1);
    expect(replayGainFactor(none, { mode: 'album', preamp: 0 })).toBe(1);
  });
});

describe('sanitizeReplayGainSettings', () => {
  it('keeps known modes, clamps and rounds the pre-amp, defaults the rest', () => {
    expect(sanitizeReplayGainSettings({ mode: 'album', preamp: 2.3 })).toEqual({
      mode: 'album',
      preamp: 2.5,
    });
    expect(sanitizeReplayGainSettings({ mode: 'track', preamp: -99 })).toEqual({
      mode: 'track',
      preamp: -12,
    });
    expect(sanitizeReplayGainSettings({ mode: 'x', preamp: -0.2 })).toEqual({
      mode: 'track',
      preamp: 0,
    });
    expect(Object.is(sanitizeReplayGainSettings({ preamp: -0.2 }).preamp, 0)).toBe(true);
    expect(sanitizeReplayGainSettings(null)).toEqual({ mode: 'track', preamp: 1.5 });
  });
});

describe('formatDb', () => {
  it('signs and rounds to 0.5 dB', () => {
    expect(formatDb(3)).toBe('+3 dB');
    expect(formatDb(0)).toBe('0 dB');
    expect(formatDb(-0.1)).toBe('0 dB');
    expect(formatDb(-6.54)).toBe('-6.5 dB');
  });
});
