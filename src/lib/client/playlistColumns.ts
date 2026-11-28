//==============================================================================
// playlistColumns.ts - the Playlist's resizable columns: their defaults and
// limits, shared by the Playlist (its header's handles) and the page (which
// seeds them from the saved layout and saves them with it).
//==============================================================================

/**
 * The column sizes the user can change.
 */
export interface PlaylistColumns {
  /**
   * The Title column's part of the room Title + Artist share (0..1).
   */
  titleShare: number;
  /**
   * The Time column's width, in CSS px (before the Playlist's zoom).
   */
  timeW: number;
}

/**
 * The sizes on first run, and after a double-click on a handle.
 */
export const COLUMN_DEFAULTS: PlaylistColumns = {
  titleShare: 0.5,
  timeW: 60,
};

/**
 * [min, max] of each size, so neither column can vanish.
 */
export const COLUMN_LIMITS: Record<keyof PlaylistColumns, [number, number]> = {
  titleShare: [0.1, 0.9],
  timeW: [28, 160],
};

/**
 * `value` kept within the limits of `key` (its default when not a number, e.g.
 * a stale saved value).
 */
export function clampColumn(value: unknown, key: keyof PlaylistColumns): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return COLUMN_DEFAULTS[key];
  const [min, max] = COLUMN_LIMITS[key];
  return Math.min(max, Math.max(min, value));
}
