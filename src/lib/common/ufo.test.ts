// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license

import { describe, expect, it } from 'vitest';
import { isShaggs } from './ufo';

describe('isShaggs', () => {
  it('finds the band in any case, with a space or an underscore', () => {
    expect(isShaggs('The Shaggs')).toBe(true);
    expect(isShaggs('', 'THE_SHAGGS - My Pal Foot Foot')).toBe(true);
    expect(isShaggs(null, undefined, '/music/the shaggs/Philosophy of the World/01.mp3')).toBe(
      true,
    );
  });

  it('finds The Spaggs too', () => {
    expect(isShaggs('The Spaggs')).toBe(true);
    expect(isShaggs('', 'the_spaggs - Philosophy of the Worm')).toBe(true);
    expect(isShaggs(null, undefined, '/music/THE SPAGGS/Philosophy of the Worm/03.mp3')).toBe(true);
  });

  it('finds the band written as one word', () => {
    expect(isShaggs('TheShaggs')).toBe(true);
    expect(isShaggs('', '', '', '/music/TheSpaggs_PhilosophyOfTheWorm.mp3')).toBe(true);
    expect(isShaggs('theshaggs', '')).toBe(true);
  });

  it('finds the band in the file name alone', () => {
    expect(isShaggs('', '', '', '/music/various/03 The Spaggs - Philosophy of the Worm.mp3')).toBe(
      true,
    );
    expect(isShaggs('', '', '', 'C:\\Music\\the_shaggs-my_pal_foot_foot.flac')).toBe(true);
  });

  it('ignores anything else', () => {
    expect(
      isShaggs('The Shags', 'Shaggs', 'The Spags', 'TheSpags', 'The-Spaggs', 'The Swaggs', ''),
    ).toBe(false);
    // A real band with a close name: not a match.
    expect(isShaggs('The Snaggs', 'TheSnaggs')).toBe(false);
    expect(isShaggs()).toBe(false);
  });
});
