// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// Unit tests for tagText: tag text a tagger wrote as UTF-8 into a Latin-1
// field, read back by music-metadata one byte per character.
//==============================================================================

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { id3v1TitleFull, repairTitle, repairUtf8 } from './tagText';

/**
 * `text` as music-metadata reads it from a Latin-1 field holding its UTF-8
 * bytes, cut to `max` bytes and trimmed (as an ID3v1 field is).
 */
const asLatin1 = (text: string, max = Infinity) =>
  Buffer.from(text, 'utf8').subarray(0, max).toString('latin1').trim();

describe('repairUtf8', () => {
  it('reads UTF-8 bytes read as Latin-1 again as UTF-8', () => {
    expect(repairUtf8(asLatin1('Live à Waterloo'))).toBe('Live à Waterloo');
    expect(repairUtf8(asLatin1("LE JE M'ÉGARE BAND"))).toBe("LE JE M'ÉGARE BAND");
    expect(repairUtf8(asLatin1('Björk - Jóga ♪'))).toBe('Björk - Jóga ♪');
  });

  it('drops a last character cut in two', () => {
    // "à" is C3 A0: 30 bytes keep its C3 only.
    expect(repairUtf8(asLatin1('LA CHAÎNE DÉBARQUE (LIVE à WATERLOO)', 30))).toBe(
      'LA CHAÎNE DÉBARQUE (LIVE',
    );
  });

  it('leaves real Latin-1 and other text as is', () => {
    for (const text of ['Été à Paris', 'Café', 'CAFÉ Ã', 'plain ASCII', 'Björk ♪', '']) {
      expect(repairUtf8(text)).toBe(text);
    }
  });
});

describe('repairTitle', () => {
  const file = "Je m'égare band (Gilles Bellerose) - La chaîne débarque (live à Waterloo)";
  const cut = asLatin1('LA CHAÎNE DÉBARQUE (LIVE à WATERLOO)', 30);

  it('completes a cut title from the file name', () => {
    expect(repairTitle(cut, file, true)).toBe('La chaîne débarque (live à Waterloo)');
    // A decomposed file name (macOS) too.
    expect(repairTitle(cut, file.normalize('NFD'), true)).toBe(
      'La chaîne débarque (live à Waterloo)',
    );
  });

  it('keeps the tag when the file name does not hold it, or it is not cut', () => {
    expect(repairTitle(cut, '05 - track', true)).toBe('LA CHAÎNE DÉBARQUE (LIVE');
    expect(repairTitle(cut, file, false)).toBe('LA CHAÎNE DÉBARQUE (LIVE');
  });
});

describe('id3v1TitleFull', () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'tweakable-tagtext-'));
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  /**
   * A file ending with an ID3v1 tag whose title is `title`'s UTF-8 bytes.
   */
  function withTitle(name: string, title: string) {
    const tag = Buffer.alloc(128);
    tag.write('TAG', 0, 'latin1');
    Buffer.from(title, 'utf8').copy(tag, 3, 0, 30);
    const p = join(dir, name);
    writeFileSync(p, Buffer.concat([Buffer.alloc(500), tag]));
    return p;
  }

  it('tells a title filling its 30 bytes from a shorter one', async () => {
    expect(await id3v1TitleFull(withTitle('a.mp3', 'LA PROPAGANDE (LIVE à WATERLOO)'))).toBe(true);
    expect(await id3v1TitleFull(withTitle('b.mp3', 'DRAG CLOWN (LIVE à WATERLOO)'))).toBe(false);
    // Cut right after a word: its last byte is a space.
    expect(await id3v1TitleFull(withTitle('c.mp3', 'LA CHAÎNE DÉBARQUE (LIVE À WATERLOO)'))).toBe(
      true,
    );
    // Padded with spaces (old taggers), not nulls.
    expect(await id3v1TitleFull(withTitle('d.mp3', 'SHORT'.padEnd(30)))).toBe(false);
    const none = join(dir, 'none.mp3');
    writeFileSync(none, Buffer.alloc(500));
    expect(await id3v1TitleFull(none)).toBe(false);
  });
});
