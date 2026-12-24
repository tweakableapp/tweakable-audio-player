// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// Unit tests for the recent playlists (recentService), through the playlist's
// own replace / clear, against a THROWAWAY database and throwaway "audio"
// files in a temp folder (TWEAKABLE_APP_DIR points there). The files hold no
// real audio: each track is named after its file, with no artist nor album.
//==============================================================================

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ContextServer } from '../context';
import { closeDb, getDbClient } from '../db';
import { addPaths, addStreamToPlaylist, clearPlaylist } from '../playlist/playlistService';
import type { NewPlaylistItem } from '../playlist/playlistRepository';
import { insertRecent } from './recentRepository';
import { saveResume } from '../settings/settingsService';
import { addStream } from '../streams/streamsService';
import {
  forgetRecentPlaylist,
  labelOf,
  listRecentPlaylists,
  MAX_RECENT,
  restoreRecentPlaylist,
} from './recentService';

let tmpDir: string;
let album: string;
let other: string;
const context = ContextServer.createBasic('en');

beforeAll(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'tweakable-app-unit-'));
  process.env.TWEAKABLE_APP_DIR = tmpDir;
  // Some Album/ 1 - One.mp3 ... 4 - Four.mp3; Other/ a.mp3, b.mp3
  album = join(tmpDir, 'Some Album');
  other = join(tmpDir, 'Other');
  mkdirSync(album, { recursive: true });
  mkdirSync(other, { recursive: true });
  for (const f of ['1 - One.mp3', '2 - Two.mp3', '3 - Three.mp3', '4 - Four.mp3']) {
    writeFileSync(join(album, f), '0123456789');
  }
  for (const f of ['a.mp3', 'b.mp3']) writeFileSync(join(other, f), '0123456789');
});

afterAll(() => {
  closeDb(); // Windows cannot delete the folder while data.db is still open
  rmSync(tmpDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await clearPlaylist(context);
  getDbClient(context).exec('DELETE FROM recent_playlists');
});

/**
 * Drop `paths` in place of the playlist, then "play" its item `index` up to
 * `position` seconds.
 */
async function playAt(paths: string[], index: number, position: number, finished = false) {
  const { items } = await addPaths(context, paths, true);
  await saveResume(context, { itemId: items[index].id, position, finished });
  return items;
}

describe('recentService', () => {
  it('keeps a played playlist when it is replaced, with where it was left', async () => {
    await playAt([album], 2, 83.5);
    await addPaths(context, [other], true);
    const recent = await listRecentPlaylists(context);
    expect(recent).toHaveLength(1);
    expect(recent[0]).toMatchObject({
      label: 'Some Album', // the folder: these tracks have no album tag
      count: 4,
      index: 2,
      position: 83.5,
      finished: false,
      current: '3 - Three',
    });
  });

  it('keeps nothing when nothing in the playlist was played', async () => {
    await addPaths(context, [album], true);
    await addPaths(context, [other], true);
    expect(await listRecentPlaylists(context)).toEqual([]);
  });

  it("keeps a played playlist when it is cleared, and uses the page's fresher resume", async () => {
    const items = await playAt([album], 0, 5);
    await clearPlaylist(context, { itemId: items[1].id, position: 12 });
    expect((await listRecentPlaylists(context))[0]).toMatchObject({ index: 1, position: 12 });
  });

  it('keeps the same list once, the latest place, and only the latest ones', async () => {
    await playAt([album], 1, 10);
    await playAt([other], 0, 3);
    await playAt([album], 3, 20);
    await addPaths(context, [other], true);
    const recent = await listRecentPlaylists(context);
    expect(recent.map((r) => [r.label, r.index])).toEqual([
      ['Some Album', 3],
      ['Other', 0],
    ]);

    // Over the limit, the oldest go first.
    const singles = join(tmpDir, 'Singles');
    mkdirSync(singles, { recursive: true });
    const files = Array.from({ length: MAX_RECENT + 2 }, (_, i) => join(singles, `${i}.mp3`));
    for (const f of files) writeFileSync(f, '0123456789');
    for (const f of files) await playAt([f], 0, 1);
    await addPaths(context, [other], true);
    const kept = await listRecentPlaylists(context);
    expect(kept).toHaveLength(MAX_RECENT);
    // Each one track: named by its title (the file name), the latest first.
    expect(kept.map((r) => r.label)).toEqual(
      Array.from({ length: MAX_RECENT }, (_, i) => `${MAX_RECENT + 1 - i}`),
    );
  });

  it('marks a playlist heard to its end as finished, and Continue starts it over', async () => {
    await playAt([album], 3, 0, true);
    await addPaths(context, [other], true);
    const [recent] = await listRecentPlaylists(context);
    expect(recent.finished).toBe(true);
    const restored = await restoreRecentPlaylist(context, recent.id);
    expect(restored).toMatchObject({ index: 0, position: 0, skipped: 0 });
  });

  it('continues a recent playlist: it replaces the playlist, which is kept in turn', async () => {
    await playAt([album], 2, 83.5);
    await playAt([other], 1, 7);
    const [albumRecent] = await listRecentPlaylists(context);
    const restored = await restoreRecentPlaylist(context, albumRecent.id);
    expect(restored.items.map((it) => it.title)).toEqual([
      '1 - One',
      '2 - Two',
      '3 - Three',
      '4 - Four',
    ]);
    expect(restored).toMatchObject({ index: 2, position: 83.5, skipped: 0 });
    // The album IS the playlist again; "Other" took its place in the list.
    const recent = await listRecentPlaylists(context);
    expect(recent.map((r) => [r.label, r.index, r.position])).toEqual([['Other', 1, 7]]);
  });

  it('leaves out the tracks whose file is gone, and goes on with the next one', async () => {
    const gone = join(album, '2b - Gone.mp3');
    writeFileSync(gone, '0123456789');
    await playAt([join(album, '1 - One.mp3'), gone, join(album, '3 - Three.mp3')], 1, 40);
    await addPaths(context, [other], true);
    rmSync(gone);
    const [recent] = await listRecentPlaylists(context);
    const restored = await restoreRecentPlaylist(context, recent.id);
    expect(restored.items.map((it) => it.title)).toEqual(['1 - One', '3 - Three']);
    // The track it was in is gone: the next one, from its start.
    expect(restored).toMatchObject({ index: 1, position: 0, skipped: 1 });
  });

  it('refuses a recent playlist none of whose files are there any more', async () => {
    const lone = join(other, 'lone.mp3');
    writeFileSync(lone, '0123456789');
    await playAt([lone], 0, 30);
    await addPaths(context, [other], true);
    rmSync(lone);
    const [recent] = await listRecentPlaylists(context);
    await expect(restoreRecentPlaylist(context, recent.id)).rejects.toThrow(/any more/);
    await expect(restoreRecentPlaylist(context, 99999)).rejects.toThrow(/no longer there/);
  });

  it('offers to continue a list dropped again that was left part way', async () => {
    await playAt([album], 2, 83.5);
    // The same folder again, in place of itself: its place is offered.
    const again = await addPaths(context, [album], true);
    expect(again.resumable).toMatchObject({ label: 'Some Album', index: 2, position: 83.5 });
    // Continuing it keeps no second copy of the list being continued.
    await restoreRecentPlaylist(context, again.resumable!.id);
    expect(await listRecentPlaylists(context)).toEqual([]);

    // Left in its first seconds: nothing to offer.
    await playAt([other], 0, 4);
    expect((await addPaths(context, [other], true)).resumable).toBeNull();
    // Added at the end (not a replace): no offer either.
    expect((await addPaths(context, [album])).resumable).toBeUndefined();
  });

  it('does not keep a playlist of online streams only', async () => {
    const streams = await addStream(context, { name: 'Radio', url: 'https://example.com/live' });
    const { items } = await addStreamToPlaylist(context, streams[0].id, true);
    await saveResume(context, { itemId: items[0].id, position: 0 });
    await addPaths(context, [album], true);
    expect(await listRecentPlaylists(context)).toEqual([]);
  });

  it('forgets a recent playlist', async () => {
    await playAt([album], 1, 10);
    await addPaths(context, [other], true);
    const [recent] = await listRecentPlaylists(context);
    await forgetRecentPlaylist(context, recent.id);
    await forgetRecentPlaylist(context, 'x'); // ignored
    expect(await listRecentPlaylists(context)).toEqual([]);
  });

  it('lists only the latest ones when more were kept under a higher limit', async () => {
    for (let i = 0; i < MAX_RECENT + 4; i++) {
      const source = join(tmpDir, `old-${i}.mp3`);
      await insertRecent(
        context,
        { savedAt: i + 1, signature: `old-${i}`, index: 0, position: 1, finished: false },
        [
          {
            kind: 'track',
            source,
            title: `${i}`,
            artist: '',
            album: '',
            duration: null,
            streamId: null,
          },
        ],
      );
    }
    const recent = await listRecentPlaylists(context);
    expect(recent.map((r) => r.label)).toEqual(
      Array.from({ length: MAX_RECENT }, (_, i) => `${MAX_RECENT + 3 - i}`),
    );
  });
});

describe('labelOf', () => {
  const track = (source: string, title: string, artist = '', album = ''): NewPlaylistItem => ({
    kind: 'track',
    source,
    title,
    artist,
    album,
    duration: null,
    streamId: null,
  });
  // A file path as this system writes it: the folder rules split on its own
  // separator.
  const file = (...parts: string[]): string => join('/', ...parts);

  it('names an album by its artist and title, a compilation by its title', () => {
    expect(
      labelOf(context, [
        track('/m/a/1.mp3', 'x', 'Band', 'Disc'),
        track('/m/b/2.mp3', 'y', 'Band', 'Disc'),
      ]),
    ).toBe('Band - Disc');
    expect(
      labelOf(context, [
        track('/m/a/1.mp3', 'x', 'One', 'Hits'),
        track('/m/a/2.mp3', 'y', 'Two', 'Hits'),
      ]),
    ).toBe('Hits');
  });

  it('else by the folder they come from, up to two levels below it', () => {
    expect(
      labelOf(context, [
        track(file('m', 'Artist', 'A1', '1.mp3'), 'x'),
        track(file('m', 'Artist', 'A2', 'CD2', '2.mp3'), 'y'),
      ]),
    ).toBe('Artist');
  });

  it('else by its first title and how many more', () => {
    const mixed = [
      track(file('home', 'me', 'Music', 'A', 'B', '1.mp3'), 'First'),
      track(file('home', 'me', 'Downloads', '2.mp3'), 'y'),
    ];
    expect(labelOf(context, mixed)).toBe('First + 1 more');
    expect(labelOf(ContextServer.createBasic('fr'), mixed)).toBe('First + 1 autre');
    expect(labelOf(context, [...mixed, track(file('x', '3.mp3'), 'z')])).toBe('First + 2 more');
    expect(labelOf(context, [track('/m/a/1.mp3', 'Alone', 'Band', 'Disc')])).toBe('Alone');
  });
});
