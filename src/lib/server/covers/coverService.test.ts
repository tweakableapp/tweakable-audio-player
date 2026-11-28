// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// Unit test for findFolderCover: the album art found next to a track, in a
// throwaway folder.
//==============================================================================

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { findFolderCover } from './coverService';

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'tweakable-covers-'));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function album(name: string, files: string[]) {
  const folder = join(dir, name);
  mkdirSync(folder);
  for (const f of files) writeFileSync(join(folder, f), f);
  return join(folder, 'track.mp3');
}

describe('findFolderCover', () => {
  it('picks the first name in the priority order', async () => {
    const track = album('a', ['track.mp3', 'front.jpg', 'folder.png', 'thumbnail.jpg']);
    const cover = await findFolderCover(track);
    expect(cover?.data.toString()).toBe('folder.png');
    expect(cover?.type).toBe('image/png');
  });

  it('matches names whatever their case', async () => {
    const cover = await findFolderCover(album('b', ['track.mp3', 'Cover.JPG']));
    expect(cover?.data.toString()).toBe('Cover.JPG');
    expect(cover?.type).toBe('image/jpeg');
  });

  it('falls back to an image named after the folder', async () => {
    const track = album('Malevolent Creation - Retribution [1992] @ V0', [
      'track.mp3',
      'Malevolent Creation.png',
      'Malevolent Creation - Retribution.jpg',
      'back.jpg',
    ]);
    const cover = await findFolderCover(track);
    expect(cover?.data.toString()).toBe('Malevolent Creation - Retribution.jpg');
    expect(cover?.type).toBe('image/jpeg');
  });

  it('prefers a usual cover name to a folder-named image', async () => {
    const track = album('Some Album', ['track.mp3', 'Some Album.jpg', 'front.png']);
    expect((await findFolderCover(track))?.data.toString()).toBe('front.png');
  });

  it('ignores an image whose name only starts a word of the folder', async () => {
    expect(await findFolderCover(album('Retribution', ['track.mp3', 'Retri.jpg']))).toBeNull();
  });

  it('returns null when there is no cover, or no usable path', async () => {
    expect(await findFolderCover(album('c', ['track.mp3', 'notes.txt', 'back.jpg']))).toBeNull();
    expect(await findFolderCover(join(dir, 'missing', 'track.mp3'))).toBeNull();
    expect(await findFolderCover('relative/track.mp3')).toBeNull();
    expect(await findFolderCover('')).toBeNull();
  });
});
