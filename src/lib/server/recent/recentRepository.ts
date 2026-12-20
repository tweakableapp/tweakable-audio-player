// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// recentRepository.ts - db access for the recent playlists (tables
// recent_playlists and recent_playlist_items, created in
// migrations/20261218004058_recent_playlists.sql).
//
// SQL only, context first. What is kept and how it is named live in
// recentService.
//==============================================================================

import { execute, getRow, getRows } from '../dbUtils';
import type { ContextServer } from '../context';
import type { NewPlaylistItem } from '../playlist/playlistRepository';

/**
 * A recent playlist's own row.
 */
export interface RecentRow {
  id: number;
  savedAt: number;
  signature: string;
  index: number;
  position: number;
  finished: boolean;
}

const COLUMNS = 'id, saved_at AS savedAt, signature, current_index AS "index", position, finished';

const ITEM_COLUMNS = 'kind, source, title, artist, album, duration, stream_id AS streamId';

/**
 * A plain object (node:sqlite rows have no prototype), finished as a boolean.
 */
function toRow(row: any): RecentRow {
  return { ...row, finished: row.finished === 1 };
}

/**
 * Every recent playlist, the latest first.
 */
export async function listRecent(context: ContextServer): Promise<RecentRow[]> {
  const rows = await getRows(
    context,
    `SELECT ${COLUMNS} FROM recent_playlists ORDER BY saved_at DESC, id DESC`,
  );
  return rows.map(toRow);
}

/**
 * One recent playlist, or null.
 */
export async function getRecent(context: ContextServer, id: number): Promise<RecentRow | null> {
  const row = await getRow(context, `SELECT ${COLUMNS} FROM recent_playlists WHERE id = ?`, [id]);
  return row ? toRow(row) : null;
}

/**
 * The recent playlist with this signature (the same items in the same order),
 * or null.
 */
export async function findRecentBySignature(
  context: ContextServer,
  signature: string,
): Promise<RecentRow | null> {
  const row = await getRow(
    context,
    `SELECT ${COLUMNS} FROM recent_playlists WHERE signature = ? ORDER BY id DESC LIMIT 1`,
    [signature],
  );
  return row ? toRow(row) : null;
}

/**
 * A recent playlist's items, in order.
 */
export async function listRecentItems(
  context: ContextServer,
  recentId: number,
): Promise<NewPlaylistItem[]> {
  const rows = await getRows<NewPlaylistItem>(
    context,
    `SELECT ${ITEM_COLUMNS} FROM recent_playlist_items WHERE recent_id = ? ORDER BY position`,
    [recentId],
  );
  return rows.map((row) => ({ ...row }));
}

/**
 * Store a recent playlist and its items; returns its id.
 */
export async function insertRecent(
  context: ContextServer,
  recent: Omit<RecentRow, 'id'>,
  items: NewPlaylistItem[],
): Promise<number> {
  const row = await getRow<{ id: number }>(
    context,
    `INSERT INTO recent_playlists (saved_at, signature, current_index, position, finished)
     VALUES (?, ?, ?, ?, ?) RETURNING id`,
    [recent.savedAt, recent.signature, recent.index, recent.position, recent.finished ? 1 : 0],
  );
  const id = Number(row!.id);
  for (const [position, item] of items.entries()) {
    await execute(
      context,
      `INSERT INTO recent_playlist_items
         (recent_id, position, kind, source, title, artist, album, duration, stream_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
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
  }
  return id;
}

/**
 * Forget a recent playlist (its items go with it).
 */
export async function deleteRecent(context: ContextServer, id: number): Promise<void> {
  await execute(context, 'DELETE FROM recent_playlists WHERE id = ?', [id]);
}

/**
 * Forget all but the `keep` latest recent playlists.
 */
export async function pruneRecent(context: ContextServer, keep: number): Promise<void> {
  await execute(
    context,
    `DELETE FROM recent_playlists WHERE id NOT IN
       (SELECT id FROM recent_playlists ORDER BY saved_at DESC, id DESC LIMIT ?)`,
    [keep],
  );
}
