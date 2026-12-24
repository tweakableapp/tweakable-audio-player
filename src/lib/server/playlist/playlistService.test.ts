// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// Unit tests for the playlist (playlistService + audioResponse), against a
// THROWAWAY database and throwaway "audio" files in a temp folder
// (TWEAKABLE_APP_DIR points there, so db.ts creates data.db in it). The files
// hold no real audio, so their tags can't be read and each track is named after
// its file - which is also what happens with an untagged file.
//==============================================================================

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ContextServer } from '../context';
import { closeDb } from '../db';
import { audioResponse } from './audioResponse';
import {
  addPaths,
  clearPlaylist,
  listItems,
  removeItems,
  reorderPlaylist,
  setDuration,
} from './playlistService';

let tmpDir: string;
let music: string;
const context = ContextServer.createBasic('en');

beforeAll(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'tweakable-app-unit-'));
  process.env.TWEAKABLE_APP_DIR = tmpDir;
  // music/
  //   10 - Last.mp3, 2 - Second.mp3, notes.txt, .hidden.mp3
  //   CD 1/1 - First.flac
  music = join(tmpDir, 'music');
  mkdirSync(join(music, 'CD 1'), { recursive: true });
  for (const f of ['10 - Last.mp3', '2 - Second.mp3', 'notes.txt', '.hidden.mp3']) {
    writeFileSync(join(music, f), '0123456789');
  }
  writeFileSync(join(music, 'CD 1', '1 - First.flac'), 'abc');
});

afterAll(() => {
  closeDb(); // Windows cannot delete the folder while data.db is still open
  rmSync(tmpDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await clearPlaylist(context);
});

describe('playlistService', () => {
  it('adds a folder: its audio files, subfolders included, in natural name order', async () => {
    const { items, added } = await addPaths(context, [music]);
    expect(added).toBe(3);
    // "2" before "10"; "CD 1" sorts after the files starting with digits.
    expect(items.map((it) => it.title)).toEqual(['2 - Second', '10 - Last', '1 - First']);
    expect(items[0]).toMatchObject({ kind: 'track', source: join(music, '2 - Second.mp3') });
  });

  it('appends dropped files at the end, in the order dropped, skipping non-audio ones', async () => {
    await addPaths(context, [join(music, '10 - Last.mp3')]);
    const { items, added } = await addPaths(context, [
      join(music, 'notes.txt'),
      join(music, 'CD 1', '1 - First.flac'),
      join(music, '2 - Second.mp3'),
    ]);
    expect(added).toBe(2);
    expect(items.map((it) => it.title)).toEqual(['10 - Last', '1 - First', '2 - Second']);
  });

  it('inserts a drop where it was dropped, keeping the order of what was dropped', async () => {
    await addPaths(context, [join(music, '10 - Last.mp3')]);
    await addPaths(context, [join(music, '2 - Second.mp3')], false, 0); // on top
    const { items } = await addPaths(context, [join(music, 'CD 1'), join(music, 'CD 1')], false, 1);
    expect(items.map((it) => it.title)).toEqual([
      '2 - Second',
      '1 - First',
      '1 - First',
      '10 - Last',
    ]);
    // Past the end, or not a number: at the end.
    const end = await addPaths(context, [join(music, '2 - Second.mp3')], false, 99);
    expect(end.items.at(-1)?.title).toBe('2 - Second');
  });

  it('reorders the items, refusing a list that does not match them', async () => {
    const { items } = await addPaths(context, [music]); // 2 - Second, 10 - Last, 1 - First
    const ids = items.map((it) => it.id);
    const list = await reorderPlaylist(context, [ids[2], ids[0], ids[1]]);
    expect(list.map((it) => it.title)).toEqual(['1 - First', '2 - Second', '10 - Last']);
    await expect(reorderPlaylist(context, [ids[0], ids[1]])).rejects.toThrow(/changed/);
    await expect(reorderPlaylist(context, [ids[0], ids[0], ids[1]])).rejects.toThrow();
    await expect(reorderPlaylist(context, null)).rejects.toThrow();
  });

  it('adds nothing for a drop without audio, or a path that does not exist', async () => {
    const { added } = await addPaths(context, [join(music, 'notes.txt'), join(music, 'nope')]);
    expect(added).toBe(0);
    expect(await listItems(context)).toEqual([]);
  });

  it('adds the tracks a dropped .m3u lists, in its order - not one found in a dropped folder', async () => {
    const album = join(tmpDir, 'album');
    mkdirSync(join(album, 'CD1'), { recursive: true });
    for (const f of ['01-Été.mp3', '02-b.mp3', 'CD1/03-c.mp3']) writeFileSync(join(album, f), 'x');
    // Latin-1 encoded, Windows separators, a name in the wrong case, a comment,
    // a missing file.
    const m3u = '#EXTM3U\r\n02-B.MP3\r\nCD1\\03-c.mp3\r\n01-Été.mp3\r\nmissing.mp3\r\n';
    writeFileSync(join(album, '00-album.m3u'), Buffer.from(m3u, 'latin1'));
    const { items, added } = await addPaths(context, [join(album, '00-album.m3u')]);
    expect(added).toBe(3);
    expect(items.map((it) => it.source)).toEqual([
      join(album, '02-b.mp3'),
      join(album, 'CD1', '03-c.mp3'),
      join(album, '01-Été.mp3'),
    ]);
    await clearPlaylist(context);
    expect((await addPaths(context, [album])).added).toBe(3); // the .m3u in it adds nothing more
  });

  it('reads the duration of a real audio file', async () => {
    // 2 seconds of silence: a minimal 8 kHz mono 16-bit WAV.
    const rate = 8000;
    const data = Buffer.alloc(rate * 2 * 2);
    const h = Buffer.alloc(44);
    h.write('RIFF', 0);
    h.writeUInt32LE(36 + data.length, 4);
    h.write('WAVEfmt ', 8);
    h.writeUInt32LE(16, 16);
    h.writeUInt16LE(1, 20); // PCM
    h.writeUInt16LE(1, 22); // mono
    h.writeUInt32LE(rate, 24);
    h.writeUInt32LE(rate * 2, 28);
    h.writeUInt16LE(2, 32);
    h.writeUInt16LE(16, 34);
    h.write('data', 36);
    h.writeUInt32LE(data.length, 40);
    const wav = join(tmpDir, 'Silence.wav');
    writeFileSync(wav, Buffer.concat([h, data]));

    const { items } = await addPaths(context, [wav]);
    expect(items[0].title).toBe('Silence');
    expect(items[0].duration).toBeCloseTo(2, 1);
  });

  it('replaces the playlist with what was dropped - unless nothing in it plays', async () => {
    await addPaths(context, [music]);
    const none = await addPaths(context, [join(music, 'notes.txt')], true);
    expect(none.added).toBe(0);
    expect(none.items).toHaveLength(3);

    const { items, added } = await addPaths(context, [join(music, 'CD 1')], true);
    expect(added).toBe(1);
    expect(items.map((it) => it.title)).toEqual(['1 - First']);
  });

  it('refuses anything but a list of absolute paths', async () => {
    await expect(addPaths(context, 'x')).rejects.toThrow();
    await expect(addPaths(context, ['relative/file.mp3'])).rejects.toThrow();
  });

  it('removes items, clears all, and records a duration', async () => {
    const { items } = await addPaths(context, [music]);
    const left = await removeItems(context, [items[1].id]);
    expect(left.map((it) => it.id)).toEqual([items[0].id, items[2].id]);
    await expect(removeItems(context, 'x')).rejects.toThrow();

    const { items: again } = await addPaths(context, [music], true);
    const rest = await removeItems(context, [again[0].id, again[2].id, 9999]);
    expect(rest.map((it) => it.id)).toEqual([again[1].id]);
    await addPaths(context, [music], true);
    const items2 = await listItems(context);

    await setDuration(context, items2[0].id, 241.5);
    expect((await listItems(context))[0].duration).toBe(241.5);
    await expect(setDuration(context, items2[0].id, -1)).rejects.toThrow();

    await clearPlaylist(context);
    expect(await listItems(context)).toEqual([]);
  });

  it('repairs ID3v1 tags written as UTF-8, a cut title completed from the file name', async () => {
    // A few silent MP3 frames (so the file is read as MP3), then an ID3v1 tag
    // whose fields hold UTF-8 bytes, cut at 30.
    const field = (text: string, length: number) => {
      const b = Buffer.alloc(length);
      Buffer.from(text, 'utf8').copy(b, 0, 0, length);
      return b;
    };
    const frame = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x64]), Buffer.alloc(413)]);
    const mp3 = (title: string) =>
      Buffer.concat([
        ...Array.from({ length: 10 }, () => frame),
        Buffer.from('TAG', 'latin1'),
        field(title, 30),
        field('Gilles Bellerose', 30),
        field("LE JE M'ÉGARE BAND", 30),
        field('2025', 4),
        field('', 30),
        Buffer.from([255]),
      ]);
    const live = join(tmpDir, 'live');
    mkdirSync(live, { recursive: true });
    const cutFile = join(live, '1 - La chaîne débarque (live à Waterloo).mp3');
    const shortFile = join(live, '2 - x.mp3');
    writeFileSync(cutFile, mp3('LA CHAÎNE DÉBARQUE (LIVE À WATERLOO)'));
    writeFileSync(shortFile, mp3('DRAG CLOWN (LIVE À WATERLOO)'));
    const { items } = await addPaths(context, [cutFile, shortFile]);
    expect(items.map(({ title, artist, album }) => ({ title, artist, album }))).toEqual([
      {
        title: 'La chaîne débarque (live à Waterloo)',
        artist: 'Gilles Bellerose',
        album: "LE JE M'ÉGARE BAND",
      },
      {
        title: 'DRAG CLOWN (LIVE À WATERLOO)',
        artist: 'Gilles Bellerose',
        album: "LE JE M'ÉGARE BAND",
      },
    ]);
  });
});

describe('audioResponse', () => {
  const file = () => join(music, '10 - Last.mp3'); // "0123456789"

  it('serves the whole file, saying it can serve ranges', async () => {
    const res = await audioResponse(file(), null);
    expect(res.status).toBe(200);
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('content-type')).toBe('audio/mpeg');
    expect(await res.text()).toBe('0123456789');
  });

  it('serves the byte range asked for (what seeking uses)', async () => {
    const mid = await audioResponse(file(), 'bytes=2-5');
    expect(mid.status).toBe(206);
    expect(mid.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(await mid.text()).toBe('2345');

    expect(await (await audioResponse(file(), 'bytes=7-')).text()).toBe('789');
    expect(await (await audioResponse(file(), 'bytes=-3')).text()).toBe('789');
    expect((await audioResponse(file(), 'bytes=20-')).status).toBe(416);
  });

  it('answers 404 for a missing file', async () => {
    expect((await audioResponse(join(music, 'gone.mp3'), null)).status).toBe(404);
  });

  /**
   * A FLAC-like file: the "fLaC" marker, then a STREAMINFO block (type 0), a
   * PICTURE block (type 6) with an empty MIME type, a PADDING block (type 1,
   * the last) and some "audio" bytes - after an ID3v2 tag if `id3` is given.
   */
  function flacFile(name: string, id3 = false): { path: string; bytes: Buffer } {
    const block = (head: number, data: Buffer) =>
      Buffer.concat([Buffer.from([head, 0, 0, data.length]), data]);
    const bytes = Buffer.concat([
      id3 ? Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 2, 0, 0]) : Buffer.alloc(0),
      Buffer.from('fLaC'),
      block(0, Buffer.alloc(34, 7)),
      block(6, Buffer.from([0, 0, 0, 3, 0, 0, 0, 0, 0xff, 0xd8])),
      block(0x80 | 1, Buffer.alloc(5)),
      Buffer.from('AUDIO'),
    ]);
    const path = join(music, name);
    writeFileSync(path, bytes);
    return { path, bytes };
  }

  it("sends a FLAC file's album art as padding (a broken one must not stop it playing)", async () => {
    for (const id3 of [false, true]) {
      const { path, bytes } = flacFile(`art${id3 ? '-id3' : ''}.flac`, id3);
      const pictureAt = (id3 ? 12 : 0) + 4 + 4 + 34;
      const expected = Buffer.from(bytes);
      expected[pictureAt] = 1;

      const res = await audioResponse(path, null);
      expect(res.headers.get('content-type')).toBe('audio/flac');
      expect(res.headers.get('content-length')).toBe(String(bytes.length));
      expect(Buffer.from(await res.arrayBuffer())).toEqual(expected);

      // A range over the block's head, and one past it (sent as on disk).
      const over = await audioResponse(path, `bytes=${pictureAt - 1}-${pictureAt + 1}`);
      expect([...Buffer.from(await over.arrayBuffer())]).toEqual([bytes[pictureAt - 1], 1, 0]);
      const past = await audioResponse(path, `bytes=${pictureAt + 1}-`);
      expect(Buffer.from(await past.arrayBuffer())).toEqual(bytes.subarray(pictureAt + 1));
    }
  });

  it('keeps the "last block" bit of a FLAC picture block it turns into padding', async () => {
    const bytes = Buffer.concat([
      Buffer.from('fLaC'),
      Buffer.from([0, 0, 0, 2, 9, 9]),
      Buffer.from([0x80 | 6, 0, 0, 1, 0]),
      Buffer.from('AUDIO'),
    ]);
    const path = join(music, 'last-art.flac');
    writeFileSync(path, bytes);
    const sent = Buffer.from(await (await audioResponse(path, null)).arrayBuffer());
    expect(sent[10]).toBe(0x80 | 1);
    expect(sent.subarray(11)).toEqual(bytes.subarray(11));
  });

  it('sends a .flac file that is not FLAC, and other files, as they are', async () => {
    const path = join(music, 'not-really.flac');
    writeFileSync(path, Buffer.from([6, 0, 0, 1, 0, 1, 2]));
    expect([...Buffer.from(await (await audioResponse(path, null)).arrayBuffer())]).toEqual([
      6, 0, 0, 1, 0, 1, 2,
    ]);
    const mp3 = join(music, 'flac-looking.mp3');
    writeFileSync(mp3, Buffer.concat([Buffer.from('fLaC'), Buffer.from([6, 0, 0, 1, 0])]));
    expect(Buffer.from(await (await audioResponse(mp3, null)).arrayBuffer())[4]).toBe(6);
  });
});
