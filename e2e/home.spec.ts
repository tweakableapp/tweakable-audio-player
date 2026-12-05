// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license

import { expect, test } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Example END-TO-END test - a real browser driving the running app (front-end +
// its own Node backend + SQLite database), i.e. the whole stack. Copy this
// shape for your own screens and flows. Run with `npm run test:e2e` (after a
// one-time `npx playwright install chromium`).

// The tests share one database (one playlist, one set of settings): they run
// one after the other, so none sees another's changes half way.
test.describe.configure({ mode: 'default' });

test('shows the audio player layout', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Streams' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Playlist' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Player' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Volume' })).toBeVisible();
});

test('the player waits for something to play', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByText(
      'Double-click a playlist item, or drop audio files or a stream here to play them.',
    ),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeDisabled();
});

test('the player height is saved in the database', async ({ page }) => {
  await page.goto('/');
  const res = await page.request.put('/api/settings/layout?lang=en', {
    data: { leftW: 300, playerH: 200 },
  });
  expect(res.ok()).toBeTruthy();
  expect(await (await page.request.get('/api/settings/layout?lang=en')).json()).toEqual({
    leftW: 300,
    playerH: 200,
  });
});

/**
 * A short silent WAV file (0.1 s, 8 kHz mono, 8 bit) at `path`.
 */
function writeSilentWav(path: string) {
  const samples = 800;
  const b = Buffer.alloc(44 + samples, 0x80);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + samples, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); // PCM
  b.writeUInt16LE(1, 22); // mono
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write('data', 36);
  b.writeUInt32LE(samples, 40);
  writeFileSync(path, b);
}

test("the Playlist bar's open files button enqueues or plays picked files", async ({ page }) => {
  // The picked files' paths come from the app's preload bridge (Electron's
  // webUtils), which a browser lacks: a stub maps a picked file to its path in
  // the test's own folder.
  const dir = mkdtempSync(join(tmpdir(), 'audio-e2e-'));
  writeSilentWav(join(dir, 'first.wav'));
  writeSilentWav(join(dir, 'second.wav'));
  await page.addInitScript((folder) => {
    (window as any).tweakable = { pathForFile: (f: File) => `${folder}/${f.name}` };
  }, dir);
  await page.goto('/');
  // The Playlist's rows only: the Streams list has rows too (sample radios).
  const rows = page.getByRole('region', { name: 'Playlist' }).locator('.ui-row');
  const pick = async (choice: string, files: string[]) => {
    await page.getByRole('button', { name: 'Open files' }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('menuitem', { name: choice }).click();
    await (await chooser).setFiles(files.map((f) => join(dir, f)));
  };

  // Enqueue: added at the end of what is there.
  await pick('Enqueue them', ['first.wav']);
  await expect(rows.filter({ hasText: 'first' })).toHaveCount(1);
  const before = await rows.count();
  await pick('Enqueue them', ['second.wav']);
  await expect(rows).toHaveCount(before + 1);
  await expect(rows.last()).toContainText('second');

  // Play: the picked files replace the playlist.
  await pick('Play them', ['second.wav', 'first.wav']);
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('second');

  await page.request.delete('/api/playlist?lang=en');
});

test('Settings > Appearance hides the open files button', async ({ page }) => {
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Open files' });
  await expect(button).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Appearance', exact: true }).click();
  const toggle = page
    .locator('.a-toggle-row', { hasText: 'Show the open files button' })
    .getByRole('checkbox');
  await expect(toggle).toBeChecked();
  await toggle.uncheck({ force: true });
  await expect(button).toHaveCount(0);

  // Remembered in the database.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Playlist' })).toBeVisible();
  await expect(button).toHaveCount(0);

  await page.request.put('/api/settings/open-files-button', { data: { on: true } });
});

/**
 * A short MP3 file at `path` whose ID3v2.3 tag holds many text frames, so its
 * Info dialog is a long one.
 */
function writeTaggedMp3(path: string) {
  const ids = ['TIT2', 'TPE1', 'TALB', 'TPE2', 'TCOM', 'TCON', 'TPUB', 'TCOP', 'TENC', 'TEXT'];
  const frames = ids.map((id) => {
    // A text frame: its id, its size, two flag bytes, then the Latin-1 text.
    const text = Buffer.from(`\0A long ${id} value. `.repeat(6), 'latin1').subarray(0, 120);
    const head = Buffer.alloc(10);
    head.write(id, 0, 'latin1');
    head.writeUInt32BE(text.length, 4);
    return Buffer.concat([head, text]);
  });
  const body = Buffer.concat(frames);
  const size = [21, 14, 7, 0].map((shift) => (body.length >> shift) & 0x7f);
  const tag = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, ...size]);

  // A few silent MPEG-1 Layer III frames (128 kbit/s, 44.1 kHz: 417 bytes).
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x00]);
  writeFileSync(path, Buffer.concat([tag, body, ...Array.from({ length: 8 }, () => frame)]));
}

test('Info > Remove ID3 tags scrolls the dialog to its confirmation buttons', async ({ page }) => {
  // A window too short for the dialog: it scrolls.
  await page.setViewportSize({ width: 900, height: 420 });
  const dir = mkdtempSync(join(tmpdir(), 'audio-e2e-'));
  writeTaggedMp3(join(dir, 'tagged.mp3'));
  const added = await page.request.post('/api/playlist?lang=en', {
    data: { paths: [join(dir, 'tagged.mp3')], replace: true },
  });
  expect(added.ok()).toBeTruthy();

  await page.goto('/');
  const playlist = page.getByRole('region', { name: 'Playlist' });
  await playlist.locator('.ui-row').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Info' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Remove ID3 tags' }).click();

  // The question takes room above the buttons: they stay in sight, whole.
  await expect(dialog.getByText('this cannot be undone')).toBeInViewport();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Remove', exact: true })).toBeInViewport({
    ratio: 1,
  });

  await page.request.delete('/api/playlist?lang=en');
});
