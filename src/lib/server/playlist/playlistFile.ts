// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// playlistFile.ts - the tracks listed in a playlist FILE on disk (.m3u, .m3u8,
// .pls), e.g. the "00-artist-album.m3u" shipped with an album.
//
// Entries are file paths, usually relative to the playlist's own folder
// (absolute ones and file:// URLs work too); web addresses are skipped (online
// radios are added as streams). Many playlists are not UTF-8 (Latin-1) and made
// on Windows ("CD1\01 - x.mp3"): both handled.
// A listed name whose case differs from the file on disk (common on Linux) is
// still found, and is kept with the disk's spelling (macOS / Windows find it as
// written: one file, one path).
//==============================================================================

import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * A playlist file is a few KB; anything bigger is not one.
 */
const MAX_BYTES = 1024 * 1024;

/**
 * Whether a file name (or path) is a playlist file.
 */
export function isPlaylistFileName(name: string): boolean {
  return /\.(m3u8?|pls)$/i.test(name);
}

/**
 * A playlist file's bytes as text: UTF-8 when valid, else Latin-1 (Windows-1252
 * mostly agrees).
 */
function decodePlaylist(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('latin1').decode(bytes);
  }
  return text.replace(/^\uFEFF/, '');
}

/**
 * The raw entries of a playlist file's text, in order (comments and web
 * addresses left out).
 */
function parsePlaylistEntries(text: string): string[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  let entries: string[];
  if (lines.some((l) => /^\[playlist\]$/i.test(l))) {
    // PLS: "File1=...", "File2=..." - in their number's order.
    const files: [number, string][] = [];
    for (const line of lines) {
      const m = /^File(\d+)\s*=\s*(.+)$/i.exec(line);
      if (m) files.push([Number(m[1]), m[2].trim()]);
    }
    entries = files.sort((a, b) => a[0] - b[0]).map(([, e]) => e);
  } else {
    // M3U: one entry per line; "#..." lines are comments / info.
    entries = lines.filter((l) => l && !l.startsWith('#'));
  }
  return entries.filter((e) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(e) || /^file:\/\//i.test(e));
}

/**
 * The name in folder `dir` that is `part`, else the one equal ignoring case;
 * null if none.
 */
async function nameIn(dir: string, part: string): Promise<string | null> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return null;
  }
  const lower = part.toLowerCase();
  return names.find((n) => n === part) ?? names.find((n) => n.toLowerCase() === lower) ?? null;
}

/**
 * `p` (which exists) with the parts below the folder `base` spelled as on
 * disk - on a case-insensitive disk (macOS, Windows) a wrong-case name exists
 * as written. Links are kept.
 */
async function diskSpelling(p: string, base: string): Promise<string> {
  const rel = path.relative(base, p);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return p;
  let current = base;
  for (const part of rel.split(path.sep)) {
    const match = await nameIn(current, part);
    if (!match) return p;
    current = path.join(current, match);
  }
  return current;
}

/**
 * `p` if it exists (spelled as on disk below `base`), else the same path with
 * each part matched ignoring case; null if none.
 */
async function findIgnoringCase(p: string, base: string): Promise<string | null> {
  try {
    await stat(p);
    return await diskSpelling(p, base);
  } catch {
    // look below
  }
  // From the deepest folder that exists (its parents may not be listable),
  // match the rest.
  const missing: string[] = [];
  let current = p;
  for (;;) {
    const parent = path.dirname(current);
    if (parent === current) return null;
    missing.unshift(path.basename(current));
    current = parent;
    try {
      await stat(current);
      break;
    } catch {
      // keep going up
    }
  }
  for (const part of missing) {
    const match = await nameIn(current, part);
    if (!match) return null;
    current = path.join(current, match);
  }
  return current;
}

/**
 * The absolute paths of the files listed in the playlist file `file` that
 * exist, in order.
 */
export async function readPlaylistFile(file: string): Promise<string[]> {
  const info = await stat(file);
  if (info.size > MAX_BYTES) return [];
  const dir = path.dirname(file);
  const out: string[] = [];
  for (const entry of parsePlaylistEntries(decodePlaylist(await readFile(file)))) {
    let p: string;
    if (/^file:\/\//i.test(entry)) {
      try {
        p = fileURLToPath(entry);
      } catch {
        continue;
      }
    } else {
      p = path.resolve(dir, path.sep === '/' ? entry.replace(/\\/g, '/') : entry);
    }
    const found = await findIgnoringCase(p, dir);
    if (found) out.push(found);
  }
  return out;
}
