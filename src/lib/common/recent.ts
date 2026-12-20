// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// recent.ts - a recent playlist (the Playlist bar's "Recent" menu), as the
// backend describes it to the page: a playlist that was replaced or cleared
// after something in it was played, kept so it can be continued.
//==============================================================================

import { formatTime } from './audio';

export interface RecentPlaylist {
  id: number;
  /**
   * What to call it: its title for a single item; "Artist - Album" or the
   * album when all its tracks share one, else the folder they all come from,
   * else its first item's title and how many more there are.
   */
  label: string;
  /**
   * How many items it has.
   */
  count: number;
  /**
   * The item that was playing when it was left (0-based).
   */
  index: number;
  /**
   * Where in that item, in seconds.
   */
  position: number;
  /**
   * Its last item had played to its end: Continue plays it again from the
   * start.
   */
  finished: boolean;
  /**
   * When it was left (epoch ms).
   */
  savedAt: number;
  /**
   * The title of the item that was playing.
   */
  current: string;
}

/**
 * Where a recent playlist was left, for its caller to word: the track that was
 * playing (1-based) of how many, and the time in it ('2:31'; '' under a
 * second).
 */
export function leftAt(recent: RecentPlaylist): { track: number; count: number; time: string } {
  return {
    track: recent.index + 1,
    count: recent.count,
    time: recent.position >= 1 ? formatTime(recent.position) : '',
  };
}
