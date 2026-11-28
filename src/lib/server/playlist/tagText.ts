// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// tagText.ts - repairing tag text that a tagger wrote as UTF-8 into a field
// meant for Latin-1: ID3v1, or an ID3v2 frame marked ISO-8859-1.
//
// music-metadata reads such a field one byte per character, as the standard
// says, so "à" (UTF-8 bytes C3 A0) comes out as "Ã" + a no-break space. When
// every character of a string fits in one byte, some of them above ASCII, and
// those bytes form valid UTF-8, the string is read again as UTF-8: real
// Latin-1 text practically never does.
// An ID3v1 field holds 30 bytes, so a tagger writing UTF-8 there may cut the
// last character in two, and cuts long titles short: the half character is
// dropped, and a title filling the field is completed from the file name when
// the name holds it.
//==============================================================================

import { open } from 'node:fs/promises';

/**
 * `bytes` without a last character cut in two (a UTF-8 lead byte missing some
 * of its continuation bytes).
 */
function withoutCutChar(bytes: Buffer): Buffer {
  let i = bytes.length - 1;
  let continuations = 0;
  while (i >= 0 && continuations < 3 && (bytes[i] & 0xc0) === 0x80) {
    i--;
    continuations++;
  }
  if (i < 0) return bytes;
  const lead = bytes[i];
  const needed = lead >= 0xf0 ? 3 : lead >= 0xe0 ? 2 : lead >= 0xc0 ? 1 : 0;
  return needed > continuations ? bytes.subarray(0, i) : bytes;
}

/**
 * `text` with UTF-8 read as Latin-1 repaired ("Ã©" -> "é"); unchanged when it
 * does not look like that.
 */
export function repairUtf8(text: string): string {
  let high = false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 0xff) return text;
    if (code >= 0x80) high = true;
  }
  if (!high) return text;
  try {
    const bytes = withoutCutChar(Buffer.from(text, 'latin1'));
    const repaired = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
    // No UTF-8 character left: it was Latin-1 ending with an accent ("Café").
    return /[^\x20-\x7e]/.test(repaired) ? repaired : text;
  } catch {
    return text;
  }
}

/**
 * Whether `file`'s ID3v1 title fills its 30 bytes (the last 128 bytes of the
 * file, "TAG" then the title), so may have been cut.
 */
export async function id3v1TitleFull(file: string): Promise<boolean> {
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    if (size < 128) return false;
    const tag = Buffer.alloc(128);
    await handle.read(tag, 0, 128, size - 128);
    // Its last byte is not padding: nulls, or spaces for old taggers.
    const padded = tag[32] === 0 || (tag[32] === 0x20 && tag[31] === 0x20);
    return tag.toString('latin1', 0, 3) === 'TAG' && !padded;
  } finally {
    await handle.close();
  }
}

/**
 * A track's title from its tags, repaired: `title` as read, `fileTitle` the
 * file name without extension, `cut` when the title is an ID3v1 one filling
 * its 30 bytes (id3v1TitleFull). A cut title is completed from the file name
 * when the name holds it ("LIVE à" + "... (live à Waterloo)" -> "... (live à
 * Waterloo)").
 */
export function repairTitle(title: string, fileTitle: string, cut: boolean): string {
  const repaired = repairUtf8(title.trim());
  if (!cut || !repaired) return repaired;
  const name = fileTitle.normalize('NFC');
  const lower = name.toLocaleLowerCase();
  // Lowercasing keeps the length of the usual text; if not, keep the tag's.
  if (lower.length !== name.length) return repaired;
  const at = lower.indexOf(repaired.normalize('NFC').toLocaleLowerCase());
  return at < 0 ? repaired : name.slice(at).trim();
}
