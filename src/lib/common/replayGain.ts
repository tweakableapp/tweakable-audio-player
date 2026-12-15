// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// replayGain.ts - ReplayGain: playing every track at the same loudness, from
// the gain a ReplayGain scanner (foobar2000, MusicBrainz Picard, rsgain,
// loudgain...) wrote into its tags.
//
// The backend reads a track's gains when it is played
// (/api/playlist/<id>/replaygain, lib/server/playlist/replayGain.ts); the
// Player multiplies its volume by replayGainFactor(). Settings > Playback
// chooses the mode (off, the track's own gain, or its album's: an album's
// tracks then keep their loudness differences) and a pre-amplification added
// to the tags' gain.
//
// The gain goes through the <audio> element's volume, which cannot go above
// 100%: a quiet track's positive gain raises it only up to there (never any
// clipping). Online streams carry no ReplayGain: they play as they come.
//==============================================================================

/**
 * Off, the track's gain, or its album's gain (each falls back on the other
 * when the file has only one).
 */
export type ReplayGainMode = 'off' | 'track' | 'album';

const REPLAYGAIN_MODES: ReplayGainMode[] = ['off', 'track', 'album'];

/**
 * The Settings > Playback choices.
 */
export interface ReplayGainSettings {
  mode: ReplayGainMode;
  /**
   * Added to the tags' gain, in dB (REPLAYGAIN_PREAMP_MIN..MAX).
   */
  preamp: number;
}

export const REPLAYGAIN_PREAMP_MIN = -12;
export const REPLAYGAIN_PREAMP_MAX = 12;

/**
 * On from the start (track gain): a file without ReplayGain tags plays as it
 * is anyway. The pre-amp starts a little up: the ReplayGain reference is
 * quieter than most music today, so tagged tracks would otherwise drop a lot.
 */
export const DEFAULT_REPLAYGAIN: ReplayGainSettings = { mode: 'track', preamp: 1.5 };

/**
 * A track's ReplayGain, in dB (relative to the ReplayGain reference
 * loudness); null when its tags have none.
 */
export interface ReplayGain {
  trackGain: number | null;
  albumGain: number | null;
}

/**
 * Keep only a known mode and a finite pre-amplification within its range
 * (rounded to 0.5 dB); anything else gives the defaults.
 */
export function sanitizeReplayGainSettings(value: unknown): ReplayGainSettings {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const mode = REPLAYGAIN_MODES.includes(v.mode as ReplayGainMode)
    ? (v.mode as ReplayGainMode)
    : DEFAULT_REPLAYGAIN.mode;
  const raw =
    typeof v.preamp === 'number' && Number.isFinite(v.preamp)
      ? v.preamp
      : DEFAULT_REPLAYGAIN.preamp;
  const clamped = Math.min(REPLAYGAIN_PREAMP_MAX, Math.max(REPLAYGAIN_PREAMP_MIN, raw));
  // + 0 turns a -0 (Math.round(-0.2)) into 0, shown "0 dB" rather than "-0".
  return { mode, preamp: Math.round(clamped * 2) / 2 + 0 };
}

/**
 * The gain to play a track at, in dB (its tags' gain for the mode + the
 * pre-amplification); null when nothing applies (off, or no gain in its
 * tags: it plays as it is).
 */
export function replayGainDb(gain: ReplayGain | null, settings: ReplayGainSettings): number | null {
  if (!gain || settings.mode === 'off') return null;
  const tagged =
    settings.mode === 'album'
      ? (gain.albumGain ?? gain.trackGain)
      : (gain.trackGain ?? gain.albumGain);
  return tagged == null ? null : tagged + settings.preamp;
}

/**
 * What the Player multiplies its volume by: the gain as an amplitude ratio
 * (-6 dB = about 0.5), 1 when nothing applies.
 */
export function replayGainFactor(gain: ReplayGain | null, settings: ReplayGainSettings): number {
  const db = replayGainDb(gain, settings);
  return db == null ? 1 : Math.pow(10, db / 20);
}

/**
 * A pre-amplification or gain as shown: "+3 dB", "0 dB", "-6.5 dB" (rounded
 * to 0.5 dB).
 */
export function formatDb(db: number): string {
  const r = Math.round(db * 2) / 2 + 0;
  return `${r > 0 ? '+' : ''}${r} dB`;
}
