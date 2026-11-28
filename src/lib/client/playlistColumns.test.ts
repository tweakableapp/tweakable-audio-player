//==============================================================================
// playlistColumns.test.ts - the Playlist's column sizes stay within limits,
// and a missing or broken saved value falls back to the default.
//==============================================================================

import { describe, expect, it } from 'vitest';
import { COLUMN_DEFAULTS, COLUMN_LIMITS, clampColumn } from './playlistColumns';

describe('clampColumn', () => {
  it('keeps a value within its limits', () => {
    expect(clampColumn(0.3, 'titleShare')).toBe(0.3);
    expect(clampColumn(0, 'titleShare')).toBe(COLUMN_LIMITS.titleShare[0]);
    expect(clampColumn(1, 'titleShare')).toBe(COLUMN_LIMITS.titleShare[1]);
    expect(clampColumn(5, 'timeW')).toBe(COLUMN_LIMITS.timeW[0]);
    expect(clampColumn(999, 'timeW')).toBe(COLUMN_LIMITS.timeW[1]);
  });

  it('falls back to the default when not a number', () => {
    expect(clampColumn(undefined, 'titleShare')).toBe(COLUMN_DEFAULTS.titleShare);
    expect(clampColumn(Number.NaN, 'timeW')).toBe(COLUMN_DEFAULTS.timeW);
    expect(clampColumn('60', 'timeW')).toBe(COLUMN_DEFAULTS.timeW);
  });
});
