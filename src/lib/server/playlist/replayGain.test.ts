// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// Unit tests for replayGain.ts: the gains found in each kind of tag, and a
// playlist track's gains read from a real (tiny, hand-built) FLAC file, against
// a THROWAWAY database and folder (TWEAKABLE_APP_DIR points there).
//==============================================================================

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ContextServer } from '../context';
import { closeDb } from '../db';
import { addPaths, clearPlaylist } from './playlistService';
import { getReplayGain, replayGainOfTags } from './replayGain';

let tmpDir: string;
const context = ContextServer.createBasic('en');

beforeAll(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'tweakable-replaygain-'));
  process.env.TWEAKABLE_APP_DIR = tmpDir;
});

afterAll(() => {
  closeDb(); // Windows cannot delete the folder while data.db is still open
  rmSync(tmpDir, { recursive: true, force: true });
});

/**
 * A FLAC file with no audio frames: its STREAMINFO and a Vorbis comment
 * block holding `comments` ("NAME=value").
 */
function flac(comments: string[]): Buffer {
  const block = (type: number, last: boolean, body: Buffer) => {
    const len = body.length;
    const head = Buffer.from([(last ? 0x80 : 0) | type, len >> 16, (len >> 8) & 0xff, len & 0xff]);
    return Buffer.concat([head, body]);
  };
  // 44100 Hz, 2 channels, 16 bits, no samples known.
  const info = Buffer.alloc(34);
  info.writeUInt16BE(4096, 0);
  info.writeUInt16BE(4096, 2);
  info.writeUIntBE((44100 << 12) | (1 << 9) | (15 << 4), 10, 4);
  const u32 = (n: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n);
    return b;
  };
  const text = (s: string) => Buffer.concat([u32(Buffer.byteLength(s)), Buffer.from(s)]);
  const vorbis = Buffer.concat([text('test'), u32(comments.length), ...comments.map(text)]);
  return Buffer.concat([Buffer.from('fLaC'), block(0, false, info), block(4, true, vorbis)]);
}

describe('replayGainOfTags', () => {
  it('reads every kind of tag, whatever the case of its name', () => {
    expect(
      replayGainOfTags({
        'ID3v2.4': [
          { id: 'TXXX:REPLAYGAIN_TRACK_GAIN', value: '-6.50 dB' },
          { id: 'TXXX:replaygain_album_gain', value: '-7.25 dB' },
        ],
      }),
    ).toEqual({ trackGain: -6.5, albumGain: -7.25 });
    expect(
      replayGainOfTags({
        iTunes: [{ id: '----:com.apple.iTunes:replaygain_track_gain', value: '+2.1 dB' }],
      }),
    ).toEqual({ trackGain: 2.1, albumGain: null });
    expect(replayGainOfTags({ APEv2: [{ id: 'REPLAYGAIN_ALBUM_GAIN', value: ['-3'] }] })).toEqual({
      trackGain: null,
      albumGain: -3,
    });
  });

  it('takes Opus R128 gains (1/256 dB at -23 LUFS) before ReplayGain tags', () => {
    expect(
      replayGainOfTags({
        vorbis: [
          { id: 'REPLAYGAIN_TRACK_GAIN', value: '-9 dB' },
          { id: 'R128_TRACK_GAIN', value: '-1280' },
          { id: 'R128_ALBUM_GAIN', value: '256' },
        ],
      }),
    ).toEqual({ trackGain: 0, albumGain: 6 });
  });

  it('ignores broken values and the other tags', () => {
    expect(
      replayGainOfTags({
        vorbis: [
          { id: 'REPLAYGAIN_TRACK_GAIN', value: 'loud' },
          { id: 'REPLAYGAIN_ALBUM_GAIN', value: '-400 dB' },
          { id: 'R128_ALBUM_GAIN', value: '1.5' },
          { id: 'REPLAYGAIN_TRACK_PEAK', value: '0.98' },
        ],
      }),
    ).toEqual({ trackGain: null, albumGain: null });
  });
});

describe('getReplayGain', () => {
  it("reads a playlist track's file, and only a playlist track's", async () => {
    await clearPlaylist(context);
    const tagged = join(tmpDir, 'tagged.flac');
    const plain = join(tmpDir, 'plain.flac');
    writeFileSync(tagged, flac(['TITLE=Tagged', 'REPLAYGAIN_TRACK_GAIN=-6.54 dB']));
    writeFileSync(plain, flac(['TITLE=Plain']));
    const { items } = await addPaths(context, [tagged, plain]);
    const byTitle = Object.fromEntries(items.map((it) => [it.title, it.id]));
    expect(await getReplayGain(context, byTitle.Tagged)).toEqual({
      trackGain: -6.54,
      albumGain: null,
    });
    expect(await getReplayGain(context, byTitle.Plain)).toEqual({
      trackGain: null,
      albumGain: null,
    });
    expect(await getReplayGain(context, 999999)).toBeNull();
    // The file gone: no gains, no error.
    rmSync(tagged);
    expect(await getReplayGain(context, byTitle.Tagged)).toEqual({
      trackGain: null,
      albumGain: null,
    });
  });
});
