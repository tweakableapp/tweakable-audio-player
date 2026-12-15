// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// Unit tests for the app's settings (settingsService: language, aurora,
// recording folder, resume point, volume, ReplayGain, layout), against a
// THROWAWAY SQLite database (TWEAKABLE_APP_DIR points at a temp folder, where
// db.ts creates data.db).
//
// A new app starts in the language the Core passes (TWEAKABLE_DEFAULT_LANG =
// the assistant's language); once the user picks one in Settings > Language,
// that saved choice wins over the Core's.
//==============================================================================

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ContextServer } from '../context';
import { closeDb } from '../db';
import {
  defaultLang,
  getAurora,
  getLang,
  getLayout,
  getOpenFilesButton,
  getRecordingFolder,
  getReplayGainSettings,
  getResume,
  getVolume,
  saveAurora,
  saveLang,
  saveLayout,
  saveOpenFilesButton,
  saveRecordingFolder,
  saveReplayGainSettings,
  saveResume,
  saveVolume,
} from './settingsService';

let tmpDir: string;

beforeAll(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'tweakable-app-unit-'));
  process.env.TWEAKABLE_APP_DIR = tmpDir;
});

afterAll(() => {
  closeDb(); // Windows cannot delete the folder while data.db is still open
  rmSync(tmpDir, { recursive: true, force: true });
});

afterEach(() => {
  delete process.env.TWEAKABLE_DEFAULT_LANG;
});

describe('settingsService language', () => {
  const context = ContextServer.createBasic('en');

  it('defaults to the language the Core passes, else English', async () => {
    expect(defaultLang()).toBe('en');
    process.env.TWEAKABLE_DEFAULT_LANG = 'fr';
    expect(defaultLang()).toBe('fr');
    process.env.TWEAKABLE_DEFAULT_LANG = 'de';
    expect(defaultLang()).toBe('en');
  });

  it('starts in the Core language while no language is saved', async () => {
    process.env.TWEAKABLE_DEFAULT_LANG = 'fr';
    expect(await getLang(context)).toBe('fr');
  });

  it('keeps the saved language over the Core language', async () => {
    process.env.TWEAKABLE_DEFAULT_LANG = 'fr';
    expect(await saveLang(context, 'en')).toBe('en');
    expect(await getLang(context)).toBe('en');
    expect(await saveLang(context, 'fr')).toBe('fr');
    process.env.TWEAKABLE_DEFAULT_LANG = 'en';
    expect(await getLang(context)).toBe('fr');
  });
});

describe('settingsService aurora', () => {
  const context = ContextServer.createBasic('en');

  it('is off until turned on, and only true turns it on', async () => {
    expect(await getAurora(context)).toBe(false);
    expect(await saveAurora(context, true)).toBe(true);
    expect(await getAurora(context)).toBe(true);
    expect(await saveAurora(context, 'yes')).toBe(false);
    expect(await getAurora(context)).toBe(false);
  });
});

describe('settingsService open files button', () => {
  const context = ContextServer.createBasic('en');

  it('is on until turned off, and only false turns it off', async () => {
    expect(await getOpenFilesButton(context)).toBe(true);
    expect(await saveOpenFilesButton(context, false)).toBe(false);
    expect(await getOpenFilesButton(context)).toBe(false);
    expect(await saveOpenFilesButton(context, 'no')).toBe(true);
    expect(await getOpenFilesButton(context)).toBe(true);
  });
});

describe('settingsService recording folder', () => {
  const context = ContextServer.createBasic('en');

  it('is unset until chosen, takes only a full path, and can be unset again', async () => {
    expect(await getRecordingFolder(context)).toBe('');
    expect(await saveRecordingFolder(context, '  /home/me/Recordings ')).toBe(
      '/home/me/Recordings',
    );
    expect(await getRecordingFolder(context)).toBe('/home/me/Recordings');
    await expect(saveRecordingFolder(context, 'relative/folder')).rejects.toThrow();
    expect(await getRecordingFolder(context)).toBe('/home/me/Recordings');
    expect(await saveRecordingFolder(context, '')).toBe('');
    expect(await getRecordingFolder(context)).toBe('');
  });
});

describe('settingsService resume (what was playing)', () => {
  const context = ContextServer.createBasic('en');

  it('remembers the item and position, and forgets on junk', async () => {
    expect(await getResume(context)).toBeNull();
    await saveResume(context, { itemId: 7, position: 83.5 });
    expect(await getResume(context)).toEqual({ itemId: 7, position: 83.5 });
    await saveResume(context, { itemId: 3, position: -2 });
    expect(await getResume(context)).toEqual({ itemId: 3, position: 0 });
    await saveResume(context, null);
    expect(await getResume(context)).toBeNull();
  });
});

describe('settingsService volume', () => {
  const context = ContextServer.createBasic('en');

  it('defaults to 70%, remembers level + mute, clamps, and rejects junk', async () => {
    expect(await getVolume(context)).toEqual({ level: 70, muted: false });
    await saveVolume(context, { level: 35, muted: true });
    expect(await getVolume(context)).toEqual({ level: 35, muted: true });
    await saveVolume(context, { level: 150.4, muted: 'yes' });
    expect(await getVolume(context)).toEqual({ level: 100, muted: false });
    await expect(saveVolume(context, { level: 'loud' })).rejects.toThrow();
    expect(await getVolume(context)).toEqual({ level: 100, muted: false });
  });
});

describe('settingsService ReplayGain', () => {
  const context = ContextServer.createBasic('en');

  it('defaults to track gain, remembers mode + pre-amp, clamps, and turns junk into the defaults', async () => {
    expect(await getReplayGainSettings(context)).toEqual({ mode: 'track', preamp: 1.5 });
    await saveReplayGainSettings(context, { mode: 'album', preamp: 3.5 });
    expect(await getReplayGainSettings(context)).toEqual({ mode: 'album', preamp: 3.5 });
    expect(await saveReplayGainSettings(context, { mode: 'track', preamp: 40 })).toEqual({
      mode: 'track',
      preamp: 12,
    });
    await saveReplayGainSettings(context, { mode: 'off', preamp: 1 });
    expect(await getReplayGainSettings(context)).toEqual({ mode: 'off', preamp: 1 });
    await saveReplayGainSettings(context, { mode: 'loud', preamp: 'x' });
    expect(await getReplayGainSettings(context)).toEqual({ mode: 'track', preamp: 1.5 });
  });
});

// The layout blob is shared: the page saves its panel sizes + the playlist
// zoom, the Settings modal its section list's width - each save must keep the
// other's fields.
describe('settingsService layout', () => {
  const context = ContextServer.createBasic('en');

  it('merges each save into the saved layout instead of replacing it', async () => {
    await saveLayout(context, { leftW: 300, playerH: 200, playlistZoom: 1.2 });
    await saveLayout(context, { settingsNavW: 240 });
    expect(await getLayout(context)).toEqual({
      leftW: 300,
      playerH: 200,
      playlistZoom: 1.2,
      settingsNavW: 240,
    });
    await saveLayout(context, { leftW: 320, playerH: 210, playlistZoom: 1 });
    expect(await getLayout(context)).toEqual({
      leftW: 320,
      playerH: 210,
      playlistZoom: 1,
      settingsNavW: 240,
    });
  });

  it('keeps the playlist column sizes with the rest', async () => {
    await saveLayout(context, { titleShare: 0.62, timeW: 70 });
    expect(await getLayout(context)).toMatchObject({ leftW: 320, titleShare: 0.62, timeW: 70 });
  });

  it('rejects a layout with no known field', async () => {
    await expect(saveLayout(context, { junk: 1 })).rejects.toThrow();
  });
});
