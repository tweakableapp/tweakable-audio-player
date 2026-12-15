// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// replayGain.ts - a playlist track's ReplayGain, read from its tags when it is
// played (/api/playlist/<id>/replaygain; see lib/common/replayGain.ts for how
// the Player uses it).
//
// Read at play time, not when the track is added: the tracks already in the
// playlist get it too, and so does a file tagged by a ReplayGain scanner after
// it was added.
// Read from the native tags, not music-metadata's common.replaygain_*: that
// one takes a value without " dB" for a ratio, and knows no R128.
// These tags are looked at, whatever case the tagger wrote the name in:
//   - REPLAYGAIN_TRACK_GAIN / REPLAYGAIN_ALBUM_GAIN ("-6.54 dB"): Vorbis
//     comments (FLAC, Ogg), ID3v2 TXXX frames (MP3), APE, iTunes freeform
//     atoms (----:com.apple.iTunes:..., M4A);
//   - R128_TRACK_GAIN / R128_ALBUM_GAIN (Opus): a whole number of 1/256 dB
//     relative to -23 LUFS, so +5 dB brings it to the ReplayGain reference
//     (-18 LUFS). Preferred when present: it is Opus's own standard.
//==============================================================================

import { parseFile } from 'music-metadata';
import type { ReplayGain } from '../../common/replayGain';
import type { ContextServer } from '../context';
import { getItem } from './playlistRepository';

/**
 * music-metadata's "native" tags: by kind of tag, each as stored (its own
 * INativeTags type is not exported by the package).
 */
type NativeTags = Record<string, { id: string; value: unknown }[]>;

/**
 * A gain's dB from a tag's value ("-6.54 dB", "+2.1 dB", "-6.54"); null if it
 * is not a number. Gains past +-60 dB are taken as broken tags.
 */
function parseDb(value: unknown): number | null {
  const text = Array.isArray(value) ? value[0] : value;
  if (typeof text !== 'string' && typeof text !== 'number') return null;
  const db = Number.parseFloat(String(text).trim());
  return Number.isFinite(db) && Math.abs(db) <= 60 ? db : null;
}

/**
 * An R128 gain's dB at the ReplayGain reference ("-1280" = -5 dB + 5 = 0 dB);
 * null if it is not a whole number. Past +-60 dB, as parseDb: a broken tag.
 */
function parseR128(value: unknown): number | null {
  const text = String(Array.isArray(value) ? value[0] : value).trim();
  if (!/^[+-]?\d+$/.test(text)) return null;
  const db = Number.parseInt(text, 10) / 256 + 5;
  return Math.abs(db) <= 60 ? db : null;
}

/**
 * The ReplayGain in a file's native tags (see the header for which ones).
 */
export function replayGainOfTags(native: NativeTags): ReplayGain {
  const found: Record<string, unknown> = {};
  for (const list of Object.values(native)) {
    for (const tag of list) {
      // "TXXX:REPLAYGAIN_TRACK_GAIN", "----:com.apple.iTunes:replaygain_..."
      // -> the name alone, in capitals.
      const name = tag.id.split(':').pop()?.toUpperCase() ?? '';
      if (/^(REPLAYGAIN|R128)_(TRACK|ALBUM)_GAIN$/.test(name) && !(name in found)) {
        found[name] = tag.value;
      }
    }
  }
  const pick = (kind: 'TRACK' | 'ALBUM') =>
    parseR128(found[`R128_${kind}_GAIN`]) ?? parseDb(found[`REPLAYGAIN_${kind}_GAIN`]);
  return { trackGain: pick('TRACK'), albumGain: pick('ALBUM') };
}

/**
 * The ReplayGain of playlist item `id`: null if it is not a track of the
 * playlist; no gains if its file cannot be read.
 */
export async function getReplayGain(
  context: ContextServer,
  id: number,
): Promise<ReplayGain | null> {
  const item = await getItem(context, id);
  if (!item || item.kind !== 'track') return null;
  try {
    const { native } = await parseFile(item.source, { duration: false, skipCovers: true });
    return replayGainOfTags(native);
  } catch {
    return { trackGain: null, albumGain: null };
  }
}
