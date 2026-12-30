// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// playlistService.ts - the playlist: adding dropped files, folders and streams,
// reordering, removing, clearing, plus a track's duration, ID3 tag removal and
// album art.
//
// The page sends the absolute paths of what was dropped on the playlist (files
// and/or folders).
// A folder contributes every audio file under it, subfolders included, in name
// order ("2 - x" before "10 - y"). A dropped playlist file (.m3u / .m3u8 /
// .pls) contributes the audio files it lists, in its order (one inside a
// dropped folder is ignored: the folder's files are added anyway).
// Each track's tags are read here, once, with music-metadata (pure JS): title
// (else the file name), artist, album and duration - text a tagger wrote as
// UTF-8 into a Latin-1 field repaired (tagText.ts). The duration comes from the
// file's headers (estimated from the file size for a constant-bitrate MP3, no
// full scan); when unknown, the page fills it in the first time the track plays
// (setDuration).
//==============================================================================

import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { parseFile, selectCover } from 'music-metadata';
import { isAudioName } from '../../common/audio';
import { isPlaylistFileName, readPlaylistFile } from './playlistFile';
import { findFolderCover } from '../covers/coverService';
import { getStream, getStreamImage } from '../streams/streamsRepository';
import { runInTransaction } from '../dbUtils';
import { removeId3 } from './id3';
import { resumableFor, snapshotPlaylist, type RecentPlaylist } from '../recent/recentService';
import { id3v1TitleFull, repairTitle, repairUtf8 } from './tagText';
import type { ContextServer } from '../context';
import {
  deleteAllItems,
  deleteItem,
  getItem,
  insertItem,
  listItems,
  nextPosition,
  setItemPosition,
  updateDuration,
  updateTags,
  type NewPlaylistItem,
  type PlaylistItem,
} from './playlistRepository';

export type { PlaylistItem } from './playlistRepository';
export { getItem, listItems };

/**
 * More than this in one drop is almost certainly a mistake (e.g. a whole disk).
 */
const MAX_FILES_PER_ADD = 5000;

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * The audio files at `p`: itself if it is one, every one under it if it is a
 * folder - and, when `dropped` (dropped itself, not found in a folder), the
 * ones a playlist file lists.
 */
async function collectAudioFiles(p: string, out: string[], dropped = false): Promise<void> {
  if (out.length >= MAX_FILES_PER_ADD) return;
  let info;
  try {
    info = await stat(p);
  } catch {
    return; // missing or unreadable
  }
  if (info.isFile()) {
    if (isAudioName(p)) out.push(p);
    else if (dropped && isPlaylistFileName(p)) {
      const listed = await readPlaylistFile(p).catch(() => []);
      for (const f of listed) {
        if (out.length >= MAX_FILES_PER_ADD) break;
        if (isAudioName(f)) out.push(f);
      }
    }
    return;
  }
  if (!info.isDirectory()) return;
  let entries: string[];
  try {
    entries = await readdir(p);
  } catch {
    return;
  }
  for (const name of entries.sort(byName.compare)) {
    if (name.startsWith('.')) continue; // hidden files and folders
    await collectAudioFiles(path.join(p, name), out);
  }
}

/**
 * A track's playlist entry, from its tags (the file name when it has none).
 */
async function readTrack(file: string): Promise<NewPlaylistItem> {
  const fileTitle = path.basename(file).replace(/\.[^.]+$/, '');
  const item: NewPlaylistItem = {
    kind: 'track',
    source: file,
    title: fileTitle,
    artist: '',
    album: '',
    duration: null,
    streamId: null,
  };
  try {
    const { common, format, native } = await parseFile(file, {
      duration: false,
      skipCovers: true,
    });
    if (common.title) {
      const fromId3v1 = native.ID3v1?.some(
        (tag) => tag.id === 'title' && tag.value === common.title,
      );
      const cut = !!fromId3v1 && (await id3v1TitleFull(file));
      item.title = repairTitle(common.title, fileTitle, cut) || fileTitle;
    }
    item.artist = repairUtf8(common.artist?.trim() || '');
    item.album = repairUtf8(common.album?.trim() || '');
    item.duration = Number.isFinite(format.duration) ? (format.duration as number) : null;
  } catch {
    // No readable tags: keep the file name.
  }
  return item;
}

/**
 * Insert `items` so the first one lands at index `at` of the playlist (0 =
 * first; null, or past the end = at the end), the others right after it, in
 * order. Run inside a transaction.
 */
async function insertItemsAt(
  context: ContextServer,
  items: NewPlaylistItem[],
  at: unknown,
): Promise<void> {
  const before = (await listItems(context)).map((it) => it.id);
  const index =
    typeof at === 'number' && Number.isInteger(at)
      ? Math.max(0, Math.min(at, before.length))
      : before.length;
  let position = await nextPosition(context);
  const added: number[] = [];
  for (const item of items) added.push(await insertItem(context, position++, item));
  if (index === before.length) return; // at the end: the positions are already right
  const order = [...before.slice(0, index), ...added, ...before.slice(index)];
  for (const [p, id] of order.entries()) await setItemPosition(context, id, p);
}

/**
 * Add what was dropped (absolute paths of files and/or folders) to the
 * playlist: at index `at` (where it was dropped; null = at the end) - or, with
 * `replace`, in place of the whole playlist (what a drop on the player does).
 * Returns the whole playlist and how many tracks were added.
 * When nothing playable was dropped (0 added), the playlist is left as it was,
 * even with `replace`.
 * A replaced playlist that was played is kept as a recent one (`resume`: the
 * page's own resume point, see snapshotPlaylist); and when the new one is a
 * recent playlist left part way (`resumable`), the page offers to continue it.
 */
export async function addPaths(
  context: ContextServer,
  paths: unknown,
  replace = false,
  at: unknown = null,
  resume: unknown = null,
): Promise<{ items: PlaylistItem[]; added: number; resumable?: RecentPlaylist | null }> {
  if (!Array.isArray(paths) || !paths.every((p) => typeof p === 'string' && path.isAbsolute(p))) {
    throw new Error(
      context.t(
        'Invalid file list.',
        'Liste de fichiers invalide.',
        'Ungültige Dateiliste.',
        'Lista de archivos no válida.',
        '無効なファイルリストです。',
      ),
    );
  }
  const files: string[] = [];
  for (const p of paths as string[]) await collectAudioFiles(p, files, true);
  // Read every file's tags BEFORE the transaction: it is slow disk work, and
  // the transaction should only hold the quick inserts.
  const tracks: NewPlaylistItem[] = [];
  for (const file of files) tracks.push(await readTrack(file));
  if (!tracks.length) return { items: await listItems(context), added: 0 };
  await runInTransaction(context, async (ctx) => {
    if (replace) {
      await snapshotPlaylist(ctx, resume);
      await deleteAllItems(ctx);
    }
    await insertItemsAt(ctx, tracks, replace ? null : at);
  });
  const items = await listItems(context);
  if (!replace) return { items, added: tracks.length };
  return { items, added: tracks.length, resumable: await resumableFor(context, items) };
}

/**
 * Put an online stream of the Streams list in the playlist: at index `at` (null
 * = at the end), or - with `replace` - in place of the whole playlist (what a
 * double-click on a stream does; a replaced playlist that was played is kept as
 * a recent one, as in addPaths). Its name is its title.
 */
export async function addStreamToPlaylist(
  context: ContextServer,
  streamId: unknown,
  replace = false,
  at: unknown = null,
  resume: unknown = null,
): Promise<{ items: PlaylistItem[]; added: number }> {
  await runInTransaction(context, async (ctx) => {
    const stream = typeof streamId === 'number' ? await getStream(ctx, streamId) : null;
    if (!stream || stream.kind !== 'stream') {
      throw new Error(
        context.t(
          'Unknown stream.',
          'Flux inconnu.',
          'Unbekannter Stream.',
          'Emisora desconocida.',
          '不明なストリームです。',
        ),
      );
    }
    if (replace) {
      await snapshotPlaylist(ctx, resume);
      await deleteAllItems(ctx);
    }
    const item: NewPlaylistItem = {
      kind: 'stream',
      source: stream.url,
      title: stream.name,
      artist: '',
      album: '',
      duration: null,
      streamId: stream.id,
    };
    await insertItemsAt(ctx, [item], replace ? null : at);
  });
  return { items: await listItems(context), added: 1 };
}

/**
 * Put the playlist in a new order (an item dragged elsewhere): `ids` is every
 * item's id, in the new order. Refused unless it lists exactly the items there
 * are (so a stale page can't lose one).
 */
export async function reorderPlaylist(
  context: ContextServer,
  ids: unknown,
): Promise<PlaylistItem[]> {
  await runInTransaction(context, async (ctx) => {
    const current = (await listItems(ctx)).map((it) => it.id);
    const valid =
      Array.isArray(ids) &&
      ids.length === current.length &&
      new Set(ids).size === ids.length &&
      ids.every((id) => current.includes(id));
    if (!valid) {
      throw new Error(
        context.t(
          'The playlist changed meanwhile: try again.',
          'La liste de lecture a changé entre-temps : réessayez.',
          'Die Wiedergabeliste hat sich inzwischen geändert: Versuche es erneut.',
          'La lista de reproducción cambió mientras tanto: vuelve a intentarlo.',
          'その間にプレイリストが変更されました：もう一度試してください。',
        ),
      );
    }
    for (const [position, id] of (ids as number[]).entries()) {
      await setItemPosition(ctx, id, position);
    }
  });
  return listItems(context);
}

/**
 * Remove the items `ids` (one or several selected); returns the playlist. Ids
 * that are not in the playlist are ignored.
 */
export async function removeItems(context: ContextServer, ids: unknown): Promise<PlaylistItem[]> {
  if (!Array.isArray(ids) || !ids.every((id) => Number.isInteger(id))) {
    throw new Error(
      context.t(
        'Bad list of items.',
        "Liste d'éléments invalide.",
        'Ungültige Liste von Elementen.',
        'Lista de elementos no válida.',
        '項目のリストが無効です。',
      ),
    );
  }
  await runInTransaction(context, async (ctx) => {
    for (const id of ids as number[]) await deleteItem(ctx, id);
  });
  return listItems(context);
}

/**
 * Empty the playlist (kept as a recent one if it was played - `resume` as in
 * addPaths).
 */
export async function clearPlaylist(context: ContextServer, resume: unknown = null): Promise<void> {
  await runInTransaction(context, async (ctx) => {
    await snapshotPlaylist(ctx, resume);
    await deleteAllItems(ctx);
  });
}

/**
 * Record a track's real duration (measured by the player).
 */
export async function setDuration(
  context: ContextServer,
  id: number,
  seconds: unknown,
): Promise<void> {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    throw new Error(
      context.t(
        'Invalid duration.',
        'Durée invalide.',
        'Ungültige Dauer.',
        'Duración no válida.',
        '無効な再生時間です。',
      ),
    );
  }
  await runInTransaction(context, (ctx) => updateDuration(ctx, id, seconds));
}

/**
 * Remove a track's ID3 tags from its file (the Info dialog's "Remove ID3
 * tags"), then show it as its other tags - or its file name - now say. Returns
 * the playlist.
 */
export async function removeItemId3(context: ContextServer, id: number): Promise<PlaylistItem[]> {
  const item = await getItem(context, id);
  if (!item || item.kind !== 'track') {
    throw new Error(
      context.t(
        'Unknown track.',
        'Piste inconnue.',
        'Unbekannter Titel.',
        'Pista desconocida.',
        '不明な曲です。',
      ),
    );
  }
  try {
    await removeId3(item.source);
  } catch (err) {
    const code = (err as { code?: string }).code;
    throw new Error(
      code === 'EACCES' || code === 'EPERM' || code === 'EBUSY'
        ? context.t(
            'The file could not be changed (read-only, or in use?).',
            "Le fichier n'a pas pu être modifié (en lecture seule, ou utilisé ?).",
            'Die Datei konnte nicht geändert werden (schreibgeschützt oder in Verwendung?).',
            'No se pudo modificar el archivo (¿es de solo lectura o está en uso?).',
            'ファイルを変更できませんでした（読み取り専用か、使用中の可能性があります）。',
          )
        : context.t(
            'The tags could not be removed.',
            "Les tags n'ont pas pu être retirés.",
            'Die Tags konnten nicht entfernt werden.',
            'No se pudieron quitar las etiquetas.',
            'タグを削除できませんでした。',
          ),
      { cause: err },
    );
  }
  const { title, artist, album } = await readTrack(item.source);
  await runInTransaction(context, (ctx) => updateTags(ctx, id, { title, artist, album }));
  return listItems(context);
}

/**
 * An item's album art: for a track, the one in its tags, else the cover image
 * in its folder; for an online stream, the image set on it in the Streams list.
 * Null if none.
 */
export async function getItemCover(
  context: ContextServer,
  id: number,
): Promise<{ data: Uint8Array; type: string } | null> {
  const item = await getItem(context, id);
  if (!item) return null;
  if (item.kind === 'stream') return item.streamId ? getStreamImage(context, item.streamId) : null;
  try {
    const { common } = await parseFile(item.source, { duration: false });
    const cover = selectCover(common.picture);
    if (cover) return { data: cover.data, type: cover.format };
  } catch {
    // Unreadable tags: try the folder.
  }
  const folder = await findFolderCover(item.source);
  return folder ? { data: new Uint8Array(folder.data), type: folder.type } : null;
}
