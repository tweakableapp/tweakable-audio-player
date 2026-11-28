// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// coverService.ts - finds the album art stored NEXT TO a track, for tracks
// without an embedded cover (playlistService.getItemCover tries the file's own
// tags first).
//
// It looks in the track's folder for the usual cover file names below, in this
// order, and picks the first one present. Names are matched case-insensitively
// ("Cover.JPG" counts), since music folders come from everywhere.
//
// Without one of those, it takes an image named after the folder: one whose
// name the folder's name starts with, followed by a non-letter or the end
// ("Malevolent Creation - Retribution.jpg" in the folder "Malevolent Creation
// - Retribution [1992] @ V0"); the longest such name wins. Only these images
// are ever read.
//==============================================================================

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const COVER_NAMES = [
  'cover.jpg',
  'cover.jpeg',
  'cover.png',
  'folder.jpg',
  'folder.jpeg',
  'folder.png',
  'album.jpg',
  'album.jpeg',
  'album.png',
  'front.jpg',
  'front.jpeg',
  'front.png',
  'default.jpg',
  'default.jpeg',
  'default.png',
  'thumbnail.jpg',
  'thumbnail.jpeg',
  'thumbnail.png',
];

/**
 * The image extensions a folder-named cover may have, with their MIME type.
 */
const IMAGE_TYPES: Record<string, FolderCover['type']> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

export interface FolderCover {
  data: Buffer;
  type: 'image/jpeg' | 'image/png';
}

/**
 * The cover image in `trackPath`'s folder, or null if there is none (or the
 * folder can't be read).
 */
export async function findFolderCover(trackPath: string): Promise<FolderCover | null> {
  if (!trackPath || !path.isAbsolute(trackPath)) return null;
  const dir = path.dirname(trackPath);
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return null;
  }
  const byLowerName = new Map<string, string>();
  for (const entry of entries) {
    const lower = entry.toLowerCase();
    if (!byLowerName.has(lower)) byLowerName.set(lower, entry);
  }
  for (const name of COVER_NAMES) {
    const actual = byLowerName.get(name);
    if (!actual) continue;
    try {
      const data = await readFile(path.join(dir, actual));
      return { data, type: name.endsWith('.png') ? 'image/png' : 'image/jpeg' };
    } catch {
      // Unreadable (e.g. a folder named cover.jpg, or no permission): try the
      // next name.
    }
  }
  for (const actual of folderNamedImages(path.basename(dir), entries)) {
    try {
      const data = await readFile(path.join(dir, actual));
      return { data, type: IMAGE_TYPES[path.extname(actual).toLowerCase()] };
    } catch {
      // Unreadable: try the next candidate.
    }
  }
  return null;
}

/**
 * The images in `entries` named after the folder `folderName` (the folder's
 * name starts with the image's name, then a non-letter / non-digit or the
 * end), case-insensitively, the longest name first.
 */
function folderNamedImages(folderName: string, entries: string[]): string[] {
  const folder = folderName.toLowerCase();
  const matches: { entry: string; length: number }[] = [];
  for (const entry of entries) {
    const ext = path.extname(entry).toLowerCase();
    if (!IMAGE_TYPES[ext]) continue;
    const base = entry.slice(0, -ext.length).trim().toLowerCase();
    if (!base || !folder.startsWith(base)) continue;
    const next = folder.charAt(base.length);
    if (next && /[\p{L}\p{N}]/u.test(next)) continue;
    matches.push({ entry, length: base.length });
  }
  return matches.sort((a, b) => b.length - a.length).map((m) => m.entry);
}
