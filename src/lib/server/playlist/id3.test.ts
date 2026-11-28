// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// Unit test for findId3 / removeId3: ID3 tags at a file's edges, in a throwaway
// folder.
//==============================================================================

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { findId3, hasId3, removeId3 } from './id3';

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'tweakable-id3-'));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

/**
 * An ID3v2.3 tag of `body` bytes (+ a footer when `footer`; "3DI" at the end of
 * a file).
 */
function id3v2(body: number, { footer = false, magic = 'ID3' } = {}) {
  const sz = [(body >> 21) & 0x7f, (body >> 14) & 0x7f, (body >> 7) & 0x7f, body & 0x7f];
  const header = Buffer.from([...Buffer.from(magic, 'latin1'), 3, 0, footer ? 0x10 : 0, ...sz]);
  if (magic === '3DI') return header;
  const tag = Buffer.concat([header, Buffer.alloc(body, 0x41)]);
  return footer
    ? Buffer.concat([tag, Buffer.from([...Buffer.from('3DI', 'latin1'), 3, 0, 0x10, ...sz])])
    : tag;
}

const id3v1 = () => Buffer.concat([Buffer.from('TAG', 'latin1'), Buffer.alloc(125, 0x20)]);
const audio = Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 7) % 251));

function file(name: string, ...parts: Buffer[]) {
  const p = join(dir, name);
  writeFileSync(p, Buffer.concat(parts));
  return p;
}

describe('findId3 / removeId3', () => {
  it('finds nothing in an untagged file, and leaves it as it is', async () => {
    const p = file('plain.mp3', audio);
    expect(hasId3(await findId3(p))).toBe(false);
    expect(await removeId3(p)).toBe(false);
    expect(readFileSync(p).equals(audio)).toBe(true);
  });

  it('removes an ID3v2 tag at the start and an ID3v1 tag at the end', async () => {
    const p = file('both.mp3', id3v2(500), audio, id3v1());
    expect(await findId3(p)).toEqual({
      start: 510,
      end: 510 + audio.length,
      size: 638 + audio.length,
    });
    expect(await removeId3(p)).toBe(true);
    expect(readFileSync(p).equals(audio)).toBe(true);
  });

  it('removes stacked ID3v2 tags, one with a footer', async () => {
    const p = file('stacked.mp3', id3v2(40, { footer: true }), id3v2(20), audio);
    expect(await removeId3(p)).toBe(true);
    expect(readFileSync(p).equals(audio)).toBe(true);
  });

  it('removes an ID3v2 tag appended at the end (found by its footer)', async () => {
    const p = file('appended.mp3', audio, id3v2(64, { footer: true }), id3v1());
    expect(await removeId3(p)).toBe(true);
    expect(readFileSync(p).equals(audio)).toBe(true);
  });

  it('leaves a tag with an impossible size alone', async () => {
    const p = file('broken.mp3', id3v2(10_000).subarray(0, 50), audio);
    expect(hasId3(await findId3(p))).toBe(false);
  });

  it('leaves no temporary file behind', () => {
    expect(readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });
});
