// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// settingsService.ts - business logic for persisted app settings.
//
// Each setting (the UI layout, the language, the aurora switch, the recording
// folder, what was playing, the volume, ReplayGain) is stored under its own key
// through the generic settings store, the structured ones as JSON. Validation
// lives here (the repository only does SQL); every write goes through
// runInTransaction.
//==============================================================================

import path from 'node:path';
import { runInTransaction } from '../dbUtils';
import { getSetting, upsertSetting } from './settingsRepository';
import type { ContextServer } from '../context';
import { LANGS, type Lang, normalizeLang } from '../../common/i18n';
import {
  DEFAULT_REPLAYGAIN,
  sanitizeReplayGainSettings,
  type ReplayGainSettings,
} from '../../common/replayGain';

export interface Layout {
  /**
   * Width of the left panel (the streams list), in CSS pixels.
   */
  leftW?: number;
  /**
   * Height of the player (bottom right), in CSS pixels.
   */
  playerH?: number;
  /**
   * The Playlist's own zoom (1 = 100%), set with Ctrl/Cmd + wheel over it or
   * its zoom control.
   */
  playlistZoom?: number;
  /**
   * The Playlist's Title column: its part of the room Title + Artist share
   * (0..1), set with the handle between them.
   */
  titleShare?: number;
  /**
   * The Playlist's Time column width, in CSS px (before its zoom).
   */
  timeW?: number;
  /**
   * Width of the Settings modal's section list (AppSettings.svelte), saved on
   * its own.
   */
  settingsNavW?: number;
}

const LAYOUT_KEY = 'layout';
const LAYOUT_FIELDS: (keyof Layout)[] = [
  'leftW',
  'playerH',
  'playlistZoom',
  'titleShare',
  'timeW',
  'settingsNavW',
];
const LANG_KEY = 'lang';

/**
 * Keep only the known numeric fields, so a malformed body can't store junk.
 * Returns null if nothing usable is present.
 */
function sanitizeLayout(value: unknown): Layout | null {
  if (!value || typeof value !== 'object') return null;
  const source = value as Record<string, unknown>;
  const out: Layout = {};
  for (const key of LAYOUT_FIELDS) {
    const n = source[key];
    if (typeof n === 'number' && Number.isFinite(n)) out[key] = n;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * The saved layout, or null if none / invalid.
 */
export async function getLayout(context: ContextServer): Promise<Layout | null> {
  const raw = await getSetting(context, LAYOUT_KEY);
  if (!raw) return null;
  try {
    return sanitizeLayout(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * Persist the layout (validated + stored as JSON) in one transaction. The given
 * fields are MERGED into the saved ones, so the page (pane sizes + zoom) and
 * the Settings modal (its section list's width) each save their own part
 * without overwriting the other's.
 */
export async function saveLayout(context: ContextServer, layout: unknown): Promise<void> {
  const clean = sanitizeLayout(layout);
  if (!clean) {
    throw new Error(
      context.t(
        'Invalid layout.',
        'Disposition invalide.',
        'Ungültiges Layout.',
        'Disposición no válida.',
        '無効なレイアウトです。',
      ),
    );
  }
  await runInTransaction(context, async (ctx) =>
    upsertSetting(ctx, LAYOUT_KEY, JSON.stringify({ ...(await getLayout(ctx)), ...clean })),
  );
}

// The app's OWN interface language (en | fr | de | es | ja), persisted in the
// app's database. Seeded on the server (+layout.server.ts) so the first render
// is already in the right language, and switched live from Settings > Language.

/**
 * The language the app starts in while none is saved: the one the Core passes
 * (its assistant's language, TWEAKABLE_DEFAULT_LANG), else English - also when
 * the app runs without a Core.
 */
export function defaultLang(): Lang {
  return normalizeLang(process.env.TWEAKABLE_DEFAULT_LANG);
}

/**
 * The interface language: the one saved in Settings > Language, else
 * defaultLang().
 */
export async function getLang(context: ContextServer): Promise<Lang> {
  const saved = await getSetting(context, LANG_KEY);
  return saved !== null && LANGS.includes(saved) ? saved : defaultLang();
}

/**
 * Persist the interface language (coerced to a supported value) in one
 * transaction.
 */
export async function saveLang(context: ContextServer, lang: unknown): Promise<Lang> {
  const clean = normalizeLang(lang);
  await runInTransaction(context, (ctx) => upsertSetting(ctx, LANG_KEY, clean));
  return clean;
}

/**
 * The aurora effect (Settings > Appearance): slowly drifting blue / purple /
 * green light over the whole app. Off until the user turns it on. Seeded on the
 * server (+layout.server.ts) so the first paint already has it, and switched
 * live from the settings.
 */
const AURORA_KEY = 'aurora';

/**
 * Whether the aurora effect is on.
 */
export async function getAurora(context: ContextServer): Promise<boolean> {
  return (await getSetting(context, AURORA_KEY)) === '1';
}

/**
 * Persist the aurora switch (only `true` turns it on) in one transaction.
 */
export async function saveAurora(context: ContextServer, on: unknown): Promise<boolean> {
  const clean = on === true;
  await runInTransaction(context, (ctx) => upsertSetting(ctx, AURORA_KEY, clean ? '1' : '0'));
  return clean;
}

/**
 * The "open files" button at the right of the Playlist bar (Settings >
 * Appearance): ON by default, so it is there for whoever looks for it; the
 * user can hide it (drag and drop works either way).
 */
const OPEN_FILES_BUTTON_KEY = 'openFilesButton';

/**
 * Whether the Playlist bar shows the "open files" button (true until turned
 * off).
 */
export async function getOpenFilesButton(context: ContextServer): Promise<boolean> {
  return (await getSetting(context, OPEN_FILES_BUTTON_KEY)) !== '0';
}

/**
 * Persist the "open files" button switch (only `false` hides it) in one
 * transaction.
 */
export async function saveOpenFilesButton(context: ContextServer, on: unknown): Promise<boolean> {
  const clean = on !== false;
  await runInTransaction(context, (ctx) =>
    upsertSetting(ctx, OPEN_FILES_BUTTON_KEY, clean ? '1' : '0'),
  );
  return clean;
}

/**
 * The folder where recorded streams are saved (Settings > Recording). Empty
 * until the user picks one; without it, the Player's record button opens that
 * setting.
 */
const RECORDING_FOLDER_KEY = 'recordingFolder';

/**
 * The recording folder (an absolute path), or '' if none is set.
 */
export async function getRecordingFolder(context: ContextServer): Promise<string> {
  return (await getSetting(context, RECORDING_FOLDER_KEY)) ?? '';
}

/**
 * Persist the recording folder: an absolute path, or '' to unset it. Returns
 * what was saved.
 */
export async function saveRecordingFolder(
  context: ContextServer,
  folder: unknown,
): Promise<string> {
  const clean = typeof folder === 'string' ? folder.trim() : '';
  if (clean && !path.isAbsolute(clean)) {
    throw new Error(
      context.t(
        'The recording folder must be a full path (e.g. /home/me/Music/Recordings).',
        "Le dossier d'enregistrement doit être un chemin complet (p. ex. /home/moi/Musique/Enregistrements).",
        'Der Aufnahmeordner muss ein vollständiger Pfad sein (z. B. /home/me/Music/Recordings).',
        'La carpeta de grabaciones debe ser una ruta completa (p. ej., /home/me/Music/Recordings).',
        '録音フォルダーはフルパスで指定してください（例：/home/me/Music/Recordings）。',
      ),
    );
  }
  await runInTransaction(context, (ctx) => upsertSetting(ctx, RECORDING_FOLDER_KEY, clean));
  return clean;
}

/**
 * What was playing (the Player), so the next launch shows it again: the
 * playlist item and, for a track, where it was (seconds). Saved while it plays
 * and on pause / seek / stop; seeded on the server (+page.server.ts).
 */
const RESUME_KEY = 'resume';

export interface Resume {
  /**
   * The playlist item that was playing.
   */
  itemId: number;
  /**
   * Where it was, in seconds (0 for an online stream).
   */
  position: number;
  /**
   * Set (true) when it was the playlist's last item and played to its end: the
   * whole playlist was heard (a recent playlist then plays again from its
   * start).
   */
  finished?: true;
}

function sanitizeResume(value: any): Resume | null {
  if (!value || typeof value !== 'object') return null;
  const { itemId, position, finished } = value;
  if (!Number.isInteger(itemId)) return null;
  return {
    itemId,
    position: Number.isFinite(position) && position > 0 ? position : 0,
    ...(finished === true ? { finished: true as const } : {}),
  };
}

/**
 * What was playing, or null if nothing (or invalid).
 */
export async function getResume(context: ContextServer): Promise<Resume | null> {
  const raw = await getSetting(context, RESUME_KEY);
  if (!raw) return null;
  try {
    return sanitizeResume(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * Persist what is playing ({ itemId, position, finished? }); anything else
 * (e.g. null) forgets it.
 */
export async function saveResume(context: ContextServer, resume: unknown): Promise<Resume | null> {
  const clean = sanitizeResume(resume);
  await runInTransaction(context, (ctx) =>
    upsertSetting(ctx, RESUME_KEY, clean ? JSON.stringify(clean) : ''),
  );
  return clean;
}

/**
 * The Player's volume (0-100) and mute, so the next launch starts at the same
 * level. Saved shortly after the user changes them (VolumeControl.svelte);
 * seeded on the server (+page.server.ts).
 */
const VOLUME_KEY = 'volume';

export interface Volume {
  /**
   * 0 to 100.
   */
  level: number;
  muted: boolean;
}

const DEFAULT_VOLUME: Volume = { level: 70, muted: false };

function sanitizeVolume(value: any): Volume | null {
  if (!value || typeof value !== 'object' || !Number.isFinite(value.level)) return null;
  return {
    level: Math.round(Math.min(100, Math.max(0, value.level))),
    muted: value.muted === true,
  };
}

/**
 * The saved volume, else DEFAULT_VOLUME.
 */
export async function getVolume(context: ContextServer): Promise<Volume> {
  const raw = await getSetting(context, VOLUME_KEY);
  if (!raw) return { ...DEFAULT_VOLUME };
  try {
    return sanitizeVolume(JSON.parse(raw)) ?? { ...DEFAULT_VOLUME };
  } catch {
    return { ...DEFAULT_VOLUME };
  }
}

/**
 * Persist the volume ({ level, muted }, level clamped to 0-100) in one
 * transaction.
 */
export async function saveVolume(context: ContextServer, volume: unknown): Promise<Volume> {
  const clean = sanitizeVolume(volume);
  if (!clean) {
    throw new Error(
      context.t(
        'Invalid volume.',
        'Volume invalide.',
        'Ungültige Lautstärke.',
        'Volumen no válido.',
        '無効な音量です。',
      ),
    );
  }
  await runInTransaction(context, (ctx) => upsertSetting(ctx, VOLUME_KEY, JSON.stringify(clean)));
  return clean;
}

/**
 * ReplayGain (Settings > Playback): the mode (off / track / album) and the
 * pre-amplification. Track gain until the user changes it; seeded on the server
 * (+page.server.ts) for the Player.
 */
const REPLAYGAIN_KEY = 'replayGain';

/**
 * The saved ReplayGain settings, else DEFAULT_REPLAYGAIN.
 */
export async function getReplayGainSettings(context: ContextServer): Promise<ReplayGainSettings> {
  const raw = await getSetting(context, REPLAYGAIN_KEY);
  if (!raw) return { ...DEFAULT_REPLAYGAIN };
  try {
    return sanitizeReplayGainSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_REPLAYGAIN };
  }
}

/**
 * Persist the ReplayGain settings (an unknown mode = the default, track gain;
 * the pre-amplification clamped) in one transaction. Returns what was saved.
 */
export async function saveReplayGainSettings(
  context: ContextServer,
  value: unknown,
): Promise<ReplayGainSettings> {
  const clean = sanitizeReplayGainSettings(value);
  await runInTransaction(context, (ctx) =>
    upsertSetting(ctx, REPLAYGAIN_KEY, JSON.stringify(clean)),
  );
  return clean;
}
