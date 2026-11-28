// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// playlist.ts - a playlist item, as the backend stores it and the page shows
// it.
//==============================================================================

export interface PlaylistItem {
  id: number;
  kind: 'track' | 'stream';
  /**
   * A track's absolute file path, or a stream's URL.
   */
  source: string;
  title: string;
  artist: string;
  album: string;
  /**
   * In seconds; null until known.
   */
  duration: number | null;
  /**
   * For an online stream: the Streams list entry it came from (its image is the
   * album art).
   */
  streamId: number | null;
}

/**
 * One line of an item's info: a label and its value, as text.
 */
export interface InfoRow {
  label: string;
  value: string;
  /**
   * A web address the value opens in the browser (a stream's site), if any.
   */
  link?: string;
}

/**
 * Everything known about a playlist item, for its Info dialog
 * (/api/playlist/<id>/info).
 */
export interface ItemInfo {
  /**
   * The file / the stream: path or address, size, format, duration...
   */
  general: InfoRow[];
  /**
   * Its tags, by kind ("ID3v2.3", "ID3v1", "vorbis"...), as stored in the file.
   */
  tags: { type: string; rows: InfoRow[] }[];
  /**
   * It has ID3 tags that "Remove ID3 tags" can take off.
   */
  removableId3: boolean;
}
