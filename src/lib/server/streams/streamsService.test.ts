// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// Unit tests for the Streams list (streamsService) and for playing a stream
// through the playlist (playlistService.addStreamToPlaylist), against a
// THROWAWAY database (TWEAKABLE_APP_DIR points at a temp folder, where db.ts
// creates data.db).
//==============================================================================

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ContextServer } from '../context';
import { closeDb } from '../db';
import {
  addStream,
  editStream,
  listStreams,
  removeImage,
  removeStream,
  reorderStreams,
  setImage,
} from './streamsService';
import { addStreamToPlaylist, getItemCover, listItems } from '../playlist/playlistService';
import { getStreamImage } from './streamsRepository';

let tmpDir: string;
const context = ContextServer.createBasic('en');

beforeAll(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'tweakable-app-unit-'));
  process.env.TWEAKABLE_APP_DIR = tmpDir;
});

afterAll(() => {
  closeDb(); // Windows cannot delete the folder while data.db is still open
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('streamsService', () => {
  it('adds streams and separators at the top: the newest first', async () => {
    await addStream(context, { name: 'Rock', url: 'http://example.com:8000/rock' });
    await addStream(context, { kind: 'separator' });
    const list = await addStream(context, {
      kind: 'stream',
      name: ' Jazz ',
      url: ' https://example.com/jazz ',
    });
    expect(list.map((s) => [s.kind, s.name, s.url])).toEqual([
      ['stream', 'Jazz', 'https://example.com/jazz'],
      ['separator', '', ''],
      ['stream', 'Rock', 'http://example.com:8000/rock'],
    ]);
  });

  it('refuses a stream without a name or a web address', async () => {
    await expect(addStream(context, { name: '', url: 'https://example.com' })).rejects.toThrow(
      'The name is missing.',
    );
    await expect(addStream(context, { name: 'X', url: 'example.com' })).rejects.toThrow(/URL/);
    await expect(addStream(context, { name: 'X', url: 'ftp://example.com' })).rejects.toThrow();
    await expect(
      addStream(context, { name: 'X', url: 'https://example.com', site: 'example.com' }),
    ).rejects.toThrow(/site/);
  });

  it('edits a stream, and deletes entries', async () => {
    const [jazz, sep] = await listStreams(context);
    let list = await editStream(context, jazz.id, {
      name: 'Jazz FM',
      url: 'https://example.org/',
      site: ' https://example.org/jazz ',
    });
    expect(list[0]).toMatchObject({
      name: 'Jazz FM',
      url: 'https://example.org/',
      site: 'https://example.org/jazz',
    });
    expect(list[2]).toMatchObject({ name: 'Rock', site: '' });
    list = await removeStream(context, sep.id);
    expect(list.map((s) => s.name)).toEqual(['Jazz FM', 'Rock']);
  });

  it('puts a stream in the playlist: replacing it, or at the end', async () => {
    const [jazz, rock] = await listStreams(context);
    await addStreamToPlaylist(context, rock.id);
    const replaced = await addStreamToPlaylist(context, jazz.id, true);
    expect(replaced.items).toHaveLength(1);
    expect(replaced.items[0]).toMatchObject({
      kind: 'stream',
      title: 'Jazz FM',
      source: 'https://example.org/',
      duration: null,
    });
    await addStreamToPlaylist(context, rock.id);
    expect((await listItems(context)).map((it) => it.title)).toEqual(['Jazz FM', 'Rock']);
    await addStreamToPlaylist(context, rock.id, false, 0); // dropped on top
    expect((await listItems(context)).map((it) => it.title)).toEqual(['Rock', 'Jazz FM', 'Rock']);
    await expect(addStreamToPlaylist(context, 9999)).rejects.toThrow('Unknown stream.');
  });

  it('reorders the entries, refusing a list that does not match them', async () => {
    await addStream(context, { kind: 'separator' });
    // separator (new: on top), Jazz FM, Rock
    const ids = (await listStreams(context)).map((s) => s.id);
    const list = await reorderStreams(context, [ids[2], ids[0], ids[1]]);
    expect(list.map((s) => (s.kind === 'separator' ? '---' : s.name))).toEqual([
      'Rock',
      '---',
      'Jazz FM',
    ]);
    await expect(reorderStreams(context, [ids[0], ids[1]])).rejects.toThrow(/changed/);
    await expect(reorderStreams(context, [ids[0], ids[0], ids[1]])).rejects.toThrow();
    await expect(reorderStreams(context, 'nope')).rejects.toThrow();
    await reorderStreams(context, ids);
    await removeStream(context, ids[0]); // back to: Jazz FM, Rock
  });

  it("stores a stream's image, which becomes the album art of the stream in the playlist", async () => {
    const [jazz] = await listStreams(context);
    expect(jazz.imageVersion).toBeNull();
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const list = await setImage(context, jazz.id, bytes, 'image/webp');
    expect(list[0].imageVersion).toBeGreaterThan(0);
    expect(await getStreamImage(context, jazz.id)).toEqual({ data: bytes, type: 'image/webp' });

    const item = (await listItems(context)).find((it) => it.streamId === jazz.id);
    expect(await getItemCover(context, item!.id)).toEqual({ data: bytes, type: 'image/webp' });

    await expect(setImage(context, jazz.id, bytes, 'text/html')).rejects.toThrow();
    await expect(setImage(context, jazz.id, new Uint8Array(), 'image/png')).rejects.toThrow();

    await removeImage(context, jazz.id);
    expect((await listStreams(context))[0].imageVersion).toBeNull();
    expect(await getItemCover(context, item!.id)).toBeNull();
  });
});
