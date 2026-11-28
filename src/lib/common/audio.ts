// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// audio.ts - what counts as an audio file (the backend uses it to pick the
// tracks out of dropped files and folders), and how a duration is shown (by the
// page, and in an item's Info dialog).
//==============================================================================

/**
 * The audio file extensions the player handles (lower case, without the dot).
 */
const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'wav'];

const AUDIO_NAME = new RegExp(`\\.(${AUDIO_EXTENSIONS.join('|')})$`, 'i');

/**
 * What the Playlist's "open files" picker offers (its `accept`): the audio
 * files, plus the playlist files a drop takes too (.m3u / .m3u8 / .pls - keep
 * in step with isPlaylistFileName in lib/server/playlist/playlistFile.ts).
 */
export const OPEN_FILES_ACCEPT = [...AUDIO_EXTENSIONS, 'm3u', 'm3u8', 'pls']
  .map((ext) => `.${ext}`)
  .join(',');

/**
 * Whether a file name (or path) has an audio extension.
 */
export function isAudioName(name: string): boolean {
  return AUDIO_NAME.test(name);
}

/**
 * A duration in seconds as m:ss (h:mm:ss from one hour); '' when unknown.
 */
export function formatTime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '';
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
