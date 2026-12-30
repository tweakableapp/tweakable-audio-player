// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// recentService.ts - the recent playlists: the playlist is kept here each time
// it is replaced or cleared after something in it was played, so it can be
// continued later where it was left (the Playlist bar's "Recent" menu).
//
// - A copy is taken INSIDE the transaction that replaces or clears the
//   playlist (snapshotPlaylist), from the playlist and the resume point (what
//   was playing, where - settingsService). The page may send its own, fresher
//   resume point with the request: the one it saves while playing is up to 5 s
//   old.
// - Only a playlist that was played is kept (the resume point is one of its
//   items), and not one made of online streams only (nothing to continue).
// - The same list again (same items, same order: its signature) replaces its
//   older copy. The 10 latest are kept.
// - Continue (restoreRecentPlaylist) puts its items back in place of the
//   playlist (which is kept in turn, unless it is that same list) and says
//   where to start: the item that was playing and where in it, or the start
//   when it had been heard to its end. Its files that are gone are left out.
//   The copy itself is dropped: it IS the playlist again.
// - Dropping a list that has a copy (e.g. the same album folder again) tells
//   the page where it was left (resumableFor), so it can offer to continue.
//==============================================================================

import { createHash } from 'node:crypto';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { runInTransaction } from '../dbUtils';
import type { ContextServer } from '../context';
import type { RecentPlaylist } from '../../common/recent';
import {
  deleteAllItems,
  insertItem,
  listItems,
  type NewPlaylistItem,
  type PlaylistItem,
} from '../playlist/playlistRepository';
import { getResume, saveResume } from '../settings/settingsService';
import {
  deleteRecent,
  findRecentBySignature,
  getRecent,
  insertRecent,
  listRecent,
  listRecentItems,
  pruneRecent,
  type RecentRow,
} from './recentRepository';

export type { RecentPlaylist };

/**
 * How many recent playlists are kept (the oldest goes first).
 */
export const MAX_RECENT = 6;

/**
 * A dropped list that has a copy is offered to continue only when it was left
 * past its first item, or this far (seconds) into it.
 */
const RESUMABLE_MIN_SECONDS = 10;

/**
 * A list's signature: its items' kinds and sources, in order, hashed.
 */
export function signatureOf(items: Pick<NewPlaylistItem, 'kind' | 'source'>[]): string {
  const hash = createHash('sha256');
  for (const item of items) hash.update(`${item.kind}\t${item.source}\n`);
  return hash.digest('hex');
}

/**
 * Keep the playlist as a recent one, if it was played. Called inside the
 * transaction that is about to replace or clear it (pass its ctx).
 * `pageResume` is the page's own resume point ({ itemId, position }: where
 * the item playing is, a few seconds fresher than the one saved), saved first
 * when given.
 */
export async function snapshotPlaylist(ctx: ContextServer, pageResume?: unknown): Promise<void> {
  if (pageResume && Number.isInteger((pageResume as { itemId?: unknown }).itemId)) {
    await saveResume(ctx, pageResume);
  }
  const items = await listItems(ctx);
  const resume = await getResume(ctx);
  const index = resume ? items.findIndex((it) => it.id === resume.itemId) : -1;
  if (!resume || index < 0) return; // not played
  if (items.every((it) => it.kind === 'stream')) return; // nothing to continue
  const signature = signatureOf(items);
  const older = await findRecentBySignature(ctx, signature);
  if (older) await deleteRecent(ctx, older.id);
  await insertRecent(
    ctx,
    {
      savedAt: Date.now(),
      signature,
      index,
      position: items[index].kind === 'stream' ? 0 : resume.position,
      finished: resume.finished === true && index === items.length - 1,
    },
    items.map(({ id: _id, ...item }) => item),
  );
  await pruneRecent(ctx, MAX_RECENT);
}

/**
 * The folder all these files come from (their nearest common folder), when
 * none is more than two folders below it (an artist's albums, an album's
 * discs); else null.
 */
function commonFolder(files: string[]): string | null {
  const dirs = files.map((f) => path.dirname(f));
  const under = (dir: string, folder: string) =>
    dir === folder || dir.startsWith(folder.endsWith(path.sep) ? folder : folder + path.sep);
  let folder = dirs[0];
  while (!dirs.every((d) => under(d, folder))) {
    const parent = path.dirname(folder);
    if (parent === folder) return null;
    folder = parent;
  }
  if (path.dirname(folder) === folder) return null; // a disk's root
  const deep = dirs.some(
    (d) => path.relative(folder, d).split(path.sep).filter(Boolean).length > 2,
  );
  return deep ? null : path.basename(folder);
}

/**
 * What to call a recent playlist: its title for a single item; "Artist -
 * Album" (or the album alone, for a compilation) when all its tracks share one
 * album, else the folder they all come from, else its first item's title and
 * how many more there are.
 */
export function labelOf(context: ContextServer, items: NewPlaylistItem[]): string {
  const first = items[0];
  if (!first) return '';
  if (items.length === 1) return first.title;
  if (items.every((it) => it.kind === 'track')) {
    const album = first.album.trim();
    if (album && items.every((it) => it.album.trim() === album)) {
      const artist = first.artist.trim();
      const oneArtist = artist && items.every((it) => it.artist.trim() === artist);
      return oneArtist ? `${artist} - ${album}` : album;
    }
    const folder = commonFolder(items.map((it) => it.source));
    if (folder) return folder;
  }
  const more = items.length - 1;
  return more === 1
    ? context.t(
        `${first.title} + 1 more`,
        `${first.title} + 1 autre`,
        `${first.title} + 1 weiterer`,
        `${first.title} + 1 más`,
        `${first.title}ほか1件`,
      )
    : context.t(
        `${first.title} + ${more} more`,
        `${first.title} + ${more} autres`,
        `${first.title} + ${more} weitere`,
        `${first.title} + ${more} más`,
        `${first.title}ほか${more}件`,
      );
}

/**
 * A recent playlist as the page shows it.
 */
function describe(
  context: ContextServer,
  row: RecentRow,
  items: NewPlaylistItem[],
): RecentPlaylist {
  return {
    id: row.id,
    label: labelOf(context, items),
    count: items.length,
    index: row.index,
    position: row.position,
    finished: row.finished,
    savedAt: row.savedAt,
    current: items[row.index]?.title ?? '',
  };
}

/**
 * The recent playlists, the latest first: at most MAX_RECENT, even when more
 * were kept under a higher limit (they go at the next snapshot).
 */
export async function listRecentPlaylists(context: ContextServer): Promise<RecentPlaylist[]> {
  const out: RecentPlaylist[] = [];
  for (const row of (await listRecent(context)).slice(0, MAX_RECENT)) {
    out.push(describe(context, row, await listRecentItems(context, row.id)));
  }
  return out;
}

/**
 * The recent copy of exactly this list (just dropped in place of the
 * playlist), if it was left part way through it - else null.
 */
export async function resumableFor(
  context: ContextServer,
  items: PlaylistItem[],
): Promise<RecentPlaylist | null> {
  if (!items.length) return null;
  const row = await findRecentBySignature(context, signatureOf(items));
  if (!row || row.finished) return null;
  if (row.index === 0 && row.position < RESUMABLE_MIN_SECONDS) return null;
  return describe(context, row, await listRecentItems(context, row.id));
}

async function isFile(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/**
 * Continue a recent playlist: its items replace the playlist (kept as a recent
 * one in turn - `pageResume` as for snapshotPlaylist). Its tracks whose file is
 * gone are left out (`skipped`). Returns the playlist and where to start: the
 * item that was playing (or, if it is gone, the next one there) and where in
 * it - the start when it had been heard to its end.
 */
export async function restoreRecentPlaylist(
  context: ContextServer,
  id: unknown,
  pageResume?: unknown,
): Promise<{ items: PlaylistItem[]; index: number; position: number; skipped: number }> {
  const gone = () =>
    new Error(
      context.t(
        'This recent playlist is no longer there.',
        "Cette liste récente n'existe plus.",
        'Diese zuletzt verwendete Wiedergabeliste ist nicht mehr da.',
        'Esta lista reciente ya no existe.',
        'この最近のプレイリストはもう存在しません。',
      ),
    );
  const row = Number.isInteger(id) ? await getRecent(context, id as number) : null;
  if (!row) throw gone();
  const saved = await listRecentItems(context, row.id);
  // Which files are still there: disk work, so before the transaction.
  const kept: number[] = [];
  for (const [i, item] of saved.entries()) {
    if (item.kind === 'stream' || (await isFile(item.source))) kept.push(i);
  }
  if (!kept.length) {
    throw new Error(
      context.t(
        'None of its files are there any more.',
        "Aucun de ses fichiers n'est encore là.",
        'Keine ihrer Dateien ist mehr da.',
        'Ya no está ninguno de sus archivos.',
        'そのファイルはどれももう存在しません。',
      ),
    );
  }
  let index = 0;
  let position = 0;
  if (!row.finished) {
    const at = kept.findIndex((i) => i >= row.index);
    if (at >= 0) {
      index = at;
      if (kept[at] === row.index) position = row.position;
    }
  }
  await runInTransaction(context, async (ctx) => {
    if (!(await getRecent(ctx, row.id))) throw gone();
    // The playlist showing now becomes a recent one - unless it is this very
    // list (dropped again): its copy is the one being continued.
    if (signatureOf(await listItems(ctx)) !== row.signature) {
      await snapshotPlaylist(ctx, pageResume);
    }
    await deleteRecent(ctx, row.id);
    await deleteAllItems(ctx);
    for (const [p, i] of kept.entries()) await insertItem(ctx, p, saved[i]);
  });
  return {
    items: await listItems(context),
    index,
    position,
    skipped: saved.length - kept.length,
  };
}

/**
 * Forget a recent playlist (its row's "x"). An unknown id is ignored.
 */
export async function forgetRecentPlaylist(context: ContextServer, id: unknown): Promise<void> {
  if (!Number.isInteger(id)) return;
  await runInTransaction(context, (ctx) => deleteRecent(ctx, id as number));
}
