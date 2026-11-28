// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// playlistRepository.ts - db access for the playlist (table playlist_items,
// created in db.ts).
//
// SQL only, context first. Ordering and validation live in playlistService.
//==============================================================================

import { execute, getRow, getRows } from '../dbUtils';
import type { ContextServer } from '../context';
import type { PlaylistItem } from '../../common/playlist';

export type { PlaylistItem };

export type NewPlaylistItem = Omit<PlaylistItem, 'id'>;

const COLUMNS = 'id, kind, source, title, artist, album, duration, stream_id AS streamId';

/**
 * Every item, in play order.
 */
export async function listItems(context: ContextServer): Promise<PlaylistItem[]> {
  // Spread into plain objects: node:sqlite rows have no prototype, which the
  // page's data serializer (devalue) may refuse.
  const rows = await getRows<PlaylistItem>(
    context,
    `SELECT ${COLUMNS} FROM playlist_items ORDER BY position, id`,
  );
  return rows.map((row) => ({ ...row }));
}

/**
 * One item, or null.
 */
export async function getItem(context: ContextServer, id: number): Promise<PlaylistItem | null> {
  const row = await getRow<PlaylistItem>(
    context,
    `SELECT ${COLUMNS} FROM playlist_items WHERE id = ?`,
    [id],
  );
  return row ? { ...row } : null;
}

/**
 * The position after the last item (0 for an empty playlist).
 */
export async function nextPosition(context: ContextServer): Promise<number> {
  const row = await getRow<{ max: number | null }>(
    context,
    'SELECT MAX(position) AS max FROM playlist_items',
  );
  return row?.max == null ? 0 : Number(row.max) + 1;
}

/**
 * Insert an item; returns its id.
 */
export async function insertItem(
  context: ContextServer,
  position: number,
  item: NewPlaylistItem,
): Promise<number> {
  const row = await getRow<{ id: number }>(
    context,
    `INSERT INTO playlist_items (position, kind, source, title, artist, album, duration, stream_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [
      position,
      item.kind,
      item.source,
      item.title,
      item.artist,
      item.album,
      item.duration,
      item.streamId,
    ],
  );
  return Number(row!.id);
}

export async function setItemPosition(
  context: ContextServer,
  id: number,
  position: number,
): Promise<void> {
  await execute(context, 'UPDATE playlist_items SET position = ? WHERE id = ?', [position, id]);
}

export async function deleteItem(context: ContextServer, id: number): Promise<void> {
  await execute(context, 'DELETE FROM playlist_items WHERE id = ?', [id]);
}

export async function deleteAllItems(context: ContextServer): Promise<void> {
  await execute(context, 'DELETE FROM playlist_items');
}

export async function updateDuration(
  context: ContextServer,
  id: number,
  seconds: number,
): Promise<void> {
  await execute(context, 'UPDATE playlist_items SET duration = ? WHERE id = ?', [seconds, id]);
}

/**
 * A track's title, artist and album, read again from its tags (after they
 * changed).
 */
export async function updateTags(
  context: ContextServer,
  id: number,
  tags: { title: string; artist: string; album: string },
): Promise<void> {
  await execute(
    context,
    'UPDATE playlist_items SET title = ?, artist = ?, album = ? WHERE id = ?',
    [tags.title, tags.artist, tags.album, id],
  );
}
