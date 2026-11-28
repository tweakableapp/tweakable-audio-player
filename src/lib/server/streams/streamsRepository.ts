// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// streamsRepository.ts - db access for the Streams list (table streams, created
// in db.ts).
//
// SQL only, context first. Validation lives in streamsService.
//==============================================================================

import { execute, getRow, getRows } from '../dbUtils';
import type { ContextServer } from '../context';
import type { StreamEntry } from '../../common/streams';

export type { StreamEntry };

/**
 * The image's bytes are NOT listed (they can be large): see getStreamImage.
 */
const COLUMNS = 'id, kind, name, url, site, image_at AS imageVersion';

/**
 * Every entry, in display order.
 */
export async function listStreams(context: ContextServer): Promise<StreamEntry[]> {
  // Plain objects: node:sqlite rows have no prototype, which the page's data
  // serializer may refuse.
  const rows = await getRows<StreamEntry>(
    context,
    `SELECT ${COLUMNS} FROM streams ORDER BY position, id`,
  );
  return rows.map((row) => ({ ...row }));
}

/**
 * One entry, or null.
 */
export async function getStream(context: ContextServer, id: number): Promise<StreamEntry | null> {
  const row = await getRow<StreamEntry>(context, `SELECT ${COLUMNS} FROM streams WHERE id = ?`, [
    id,
  ]);
  return row ? { ...row } : null;
}

/**
 * Add an entry at the top of the list; returns its id.
 */
export async function insertStream(
  context: ContextServer,
  entry: Omit<StreamEntry, 'id' | 'imageVersion'>,
): Promise<number> {
  // New entries go FIRST: one position before the current first (positions may
  // go negative).
  const row = await getRow<{ min: number | null }>(
    context,
    'SELECT MIN(position) AS min FROM streams',
  );
  const position = row?.min == null ? 0 : Number(row.min) - 1;
  const added = await getRow<{ id: number }>(
    context,
    'INSERT INTO streams (position, kind, name, url, site) VALUES (?, ?, ?, ?, ?) RETURNING id',
    [position, entry.kind, entry.name, entry.url, entry.site],
  );
  return Number(added?.id);
}

export async function updateStream(
  context: ContextServer,
  id: number,
  stream: { name: string; url: string; site: string },
): Promise<void> {
  await execute(
    context,
    "UPDATE streams SET name = ?, url = ?, site = ? WHERE id = ? AND kind = 'stream'",
    [stream.name, stream.url, stream.site, id],
  );
}

/**
 * A stream's image, or null if it has none.
 */
export async function getStreamImage(
  context: ContextServer,
  id: number,
): Promise<{ data: Uint8Array; type: string } | null> {
  const row = await getRow<{ image: Uint8Array; image_type: string }>(
    context,
    'SELECT image, image_type FROM streams WHERE id = ? AND image IS NOT NULL',
    [id],
  );
  return row ? { data: row.image, type: row.image_type } : null;
}

/**
 * Set (or, with null, remove) a stream's image.
 */
export async function setStreamImage(
  context: ContextServer,
  id: number,
  image: { data: Uint8Array; type: string } | null,
): Promise<void> {
  await execute(
    context,
    "UPDATE streams SET image = ?, image_type = ?, image_at = ? WHERE id = ? AND kind = 'stream'",
    image ? [image.data, image.type, Date.now(), id] : [null, null, null, id],
  );
}

export async function setStreamPosition(
  context: ContextServer,
  id: number,
  position: number,
): Promise<void> {
  await execute(context, 'UPDATE streams SET position = ? WHERE id = ?', [position, id]);
}

export async function deleteStream(context: ContextServer, id: number): Promise<void> {
  await execute(context, 'DELETE FROM streams WHERE id = ?', [id]);
}
