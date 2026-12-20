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
  await expect(page.getByRole('heading', { name: 'Playlist', exact: true })).toBeVisible();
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
 * A silent WAV file (8 kHz mono, 8 bit) at `path`, `seconds` long (0.1 s by
 * default).
 */
function writeSilentWav(path: string, seconds = 0.1) {
  const samples = Math.round(8000 * seconds);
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
  await expect(page.getByRole('heading', { name: 'Playlist', exact: true })).toBeVisible();
  await expect(button).toHaveCount(0);

  await page.request.put('/api/settings/open-files-button', { data: { on: true } });
});

/**
 * An ID3v2.3 frame: its id, its size, two flag bytes, then its content.
 */
function id3Frame(id: string, content: Buffer): Buffer {
  const head = Buffer.alloc(10);
  head.write(id, 0, 'latin1');
  head.writeUInt32BE(content.length, 4);
  return Buffer.concat([head, content]);
}

/**
 * A short MP3 file at `path`: an ID3v2.3 tag holding these frames, then a few
 * silent MPEG-1 Layer III frames (128 kbit/s, 44.1 kHz: 417 bytes).
 */
function writeMp3(path: string, frames: Buffer[]) {
  const body = Buffer.concat(frames);
  const size = [21, 14, 7, 0].map((shift) => (body.length >> shift) & 0x7f);
  const tag = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, ...size]);
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x00]);
  writeFileSync(path, Buffer.concat([tag, body, ...Array.from({ length: 8 }, () => frame)]));
}

/**
 * A short MP3 file at `path` whose tag holds many text frames (Latin-1 text),
 * so its Info dialog is a long one.
 */
function writeTaggedMp3(path: string) {
  const ids = ['TIT2', 'TPE1', 'TALB', 'TPE2', 'TCOM', 'TCON', 'TPUB', 'TCOP', 'TENC', 'TEXT'];
  writeMp3(
    path,
    ids.map((id) =>
      id3Frame(id, Buffer.from(`\0A long ${id} value. `.repeat(6), 'latin1').subarray(0, 120)),
    ),
  );
}

test('Info > keeps its title on top; Remove ID3 tags scrolls to its confirmation', async ({
  page,
}) => {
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

  // Scrolled to its end, the dialog keeps its title and its "X" in sight; it
  // has no Close button at the bottom.
  const body = dialog.locator('[data-dialog-body]');
  await expect(dialog.getByRole('button', { name: 'Remove ID3 tags' })).toBeVisible();
  await body.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(dialog.getByRole('heading', { level: 2 })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Close' })).toHaveCount(1);

  await dialog.getByRole('button', { name: 'Remove ID3 tags' }).click();

  // The question takes room above the buttons: they stay in sight, whole.
  await expect(dialog.getByText('this cannot be undone')).toBeInViewport();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Remove', exact: true })).toBeInViewport({
    ratio: 1,
  });

  await page.request.delete('/api/playlist?lang=en');
});

/**
 * A short MP3 file at `path` whose tag holds a ReplayGain track gain: a user
 * text frame (TXXX: the encoding, 0 = Latin-1, the description, a zero byte,
 * the value) "REPLAYGAIN_TRACK_GAIN" = `gain`.
 */
function writeReplayGainMp3(path: string, gain: string) {
  writeMp3(path, [id3Frame('TXXX', Buffer.from(`\0REPLAYGAIN_TRACK_GAIN\0${gain}`, 'latin1'))]);
}

test("ReplayGain lowers the player's volume by the track's gain, live from Settings", async ({
  page,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'audio-e2e-'));
  writeReplayGainMp3(join(dir, 'loud.mp3'), '-6.00 dB');
  await page.request.put('/api/settings/volume', { data: { level: 70, muted: false } });
  // On by default (track gain): nothing to set.
  const added = await page.request.post('/api/playlist?lang=en', {
    data: { paths: [join(dir, 'loud.mp3')], replace: true },
  });
  expect(added.ok()).toBeTruthy();

  await page.goto('/');
  await page.getByRole('region', { name: 'Playlist' }).locator('.ui-row').first().dblclick();
  const volume = () => page.locator('audio').evaluate((a: HTMLAudioElement) => a.volume);
  // 70% x (-6 dB + the default pre-amp, 1.5 dB) = 70% x -4.5 dB (x 0.596).
  await expect.poll(volume).toBeCloseTo(0.417, 2);

  // Settings > Playback: off gives the plain volume back, at once.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Playback', exact: true }).click();
  await page.getByRole('radio', { name: /^Off/ }).check();
  await expect.poll(volume).toBeCloseTo(0.7, 2);
  // Album gain: this file has none, so its track gain is used.
  await page.getByRole('radio', { name: /^Album gain/ }).check();
  await expect.poll(volume).toBeCloseTo(0.417, 2);
  expect(await (await page.request.get('/api/settings/replaygain')).json()).toEqual({
    mode: 'album',
    preamp: 1.5,
  });

  await page.request.put('/api/settings/replaygain', { data: { mode: 'track', preamp: 1.5 } });
  await page.request.delete('/api/playlist?lang=en');
});

test('a track starts loading while its ReplayGain is read, then plays at its gain', async ({
  page,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'audio-e2e-'));
  writeReplayGainMp3(join(dir, 'loud.mp3'), '-6.00 dB');
  await page.request.put('/api/settings/volume', { data: { level: 70, muted: false } });
  const added = await page.request.post('/api/playlist?lang=en', {
    data: { paths: [join(dir, 'loud.mp3')], replace: true },
  });
  expect(added.ok()).toBeTruthy();
  // A slow tag read (a sleeping drive): the gain comes 1.5 s late.
  await page.route('**/replaygain', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });

  await page.goto('/');
  await page.getByRole('region', { name: 'Playlist' }).locator('.ui-row').first().dblclick();
  // The element already has the new file (the old one stopped)...
  await expect
    .poll(() => page.locator('audio').evaluate((a: HTMLAudioElement) => a.src), { timeout: 1000 })
    .toContain('/audio');
  // ...and plays it once the gain is known: 70% x -4.5 dB (pre-amp 1.5 dB).
  await expect
    .poll(() => page.locator('audio').evaluate((a: HTMLAudioElement) => a.volume))
    .toBeCloseTo(0.417, 2);

  await page.request.delete('/api/playlist?lang=en');
});

test('Delete on a stream removes it once confirmed', async ({ page }) => {
  // The confirmation used to close before it confirmed: closing cleared the
  // stream to delete, so the delete ran with nothing and the stream stayed.
  const added = await page.request.post('/api/streams?lang=en', {
    data: { kind: 'stream', name: 'E2E radio to delete', url: 'http://example.com/radio' },
  });
  expect(added.ok()).toBeTruthy();

  await page.goto('/');
  const streams = page.getByRole('region', { name: 'Streams' });
  const row = streams.getByRole('button', { name: 'E2E radio to delete' });
  await row.click();
  await row.press('Delete');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Delete "E2E radio to delete" from the streams?')).toBeVisible();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(0);
  // Gone from the database too: the reloaded page (rendered by the backend)
  // does not list it.
  await page.reload();
  await expect(streams).toBeVisible();
  await expect(row).toHaveCount(0);
});

test('Recent playlists: continue a replaced playlist, or one dropped again', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'audio-e2e-'));
  for (const f of ['first.wav', 'second.wav', 'third.wav']) writeSilentWav(join(dir, f));
  await page.addInitScript((folder) => {
    (window as any).tweakable = { pathForFile: (f: File) => `${folder}/${f.name}` };
  }, dir);
  const two = [join(dir, 'first.wav'), join(dir, 'second.wav')];
  // Played up to its 2nd track, then replaced: kept as a recent playlist.
  const playTwo = async () => {
    const res = await page.request.post('/api/playlist?lang=en', {
      data: { paths: two, replace: true },
    });
    const { items } = await res.json();
    await page.request.put('/api/settings/resume', { data: { itemId: items[1].id, position: 0 } });
  };
  await playTwo();
  await page.request.post('/api/playlist?lang=en', {
    data: { paths: [join(dir, 'third.wav')], replace: true },
  });

  await page.goto('/');
  const rows = page.getByRole('region', { name: 'Playlist' }).locator('.ui-row');
  await expect(rows).toHaveCount(1);
  // The clock button opens the menu, and closes it again.
  const recentButton = page.getByRole('button', { name: 'Recent playlists' });
  const menu = page.getByRole('dialog', { name: 'Recent playlists' });
  await recentButton.click();
  await expect(menu).toBeVisible();
  await recentButton.click();
  await expect(menu).toHaveCount(0);
  await recentButton.click();
  // Named after the folder its tracks come from; where it was left.
  const entry = menu.getByRole('button', { name: /Track 2 of 2/ });
  await expect(entry).toContainText(dir.slice(dir.lastIndexOf('/') + 1));
  await entry.click();
  await expect(menu).toHaveCount(0);
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('first');

  // The same two files dropped again (here: picked to play): the bar offers to
  // continue where they were left.
  await playTwo();
  await page.goto('/');
  await page.getByRole('button', { name: 'Open files' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Play them' }).click();
  await (await chooser).setFiles(two);
  await expect(page.getByText('You were at track 2 of 2.')).toBeVisible();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByText('You were at track 2 of 2.')).toHaveCount(0);
  await expect(rows).toHaveCount(2);

  // Clean up: an empty playlist, no recent playlists.
  await page.request.delete('/api/playlist?lang=en');
  for (const r of await (await page.request.get('/api/recent?lang=en')).json()) {
    await page.request.delete(`/api/recent/${r.id}`);
  }
});

test('the column strip opens over the Playlist bar, not near its buttons', async ({ page }) => {
  // The strip shows only once the playlist holds something.
  const dir = mkdtempSync(join(tmpdir(), 'audio-e2e-'));
  writeSilentWav(join(dir, 'one.wav'));
  const added = await page.request.post('/api/playlist?lang=en', {
    data: { paths: [join(dir, 'one.wav')], replace: true },
  });
  expect(added.ok()).toBeTruthy();
  await page.goto('/');
  const strip = page.locator('.cols-bar');
  const recent = page.getByRole('button', { name: 'Recent playlists' });
  await page.getByRole('heading', { name: 'Playlist', exact: true }).hover();
  await expect(strip).toHaveClass(/\bshown\b/);
  await recent.hover();
  await expect(strip).not.toHaveClass(/\bshown\b/);
  // A bit left of the button too: a pointer on its way to it.
  const box = (await recent.boundingBox())!;
  await page.mouse.move(box.x - 20, box.y + box.height / 2);
  await expect(strip).not.toHaveClass(/\bshown\b/);
  await page.getByRole('button', { name: 'Open files' }).hover();
  await expect(strip).not.toHaveClass(/\bshown\b/);
  // Not while the Recent playlists menu is open, even over the bar or the
  // strip itself.
  await recent.click();
  await page.getByRole('heading', { name: 'Playlist', exact: true }).hover();
  await expect(strip).not.toHaveClass(/\bshown\b/);
  await expect(strip).toHaveClass(/\boff\b/);
  // Closed (the clock button again): the bar opens it again.
  await recent.click();
  await expect(page.getByRole('dialog', { name: 'Recent playlists' })).toHaveCount(0);
  await page.getByRole('heading', { name: 'Playlist', exact: true }).hover();
  await expect(strip).toHaveClass(/\bshown\b/);

  await page.request.delete('/api/playlist?lang=en');
});

test('a double-click on a Recent playlists row does not play the row under it', async ({
  page,
}) => {
  // Long enough tracks that none ends during the test; left at the 20th.
  const dir = mkdtempSync(join(tmpdir(), 'audio-e2e-'));
  const paths = Array.from({ length: 30 }, (_, n) => join(dir, `track${n + 1}.wav`));
  for (const p of paths) writeSilentWav(p, 30);
  const res = await page.request.post('/api/playlist?lang=en', {
    data: { paths, replace: true },
  });
  const { items } = await res.json();
  await page.request.put('/api/settings/resume', { data: { itemId: items[19].id, position: 5 } });
  await page.request.post('/api/playlist?lang=en', {
    data: { paths: [paths[0]], replace: true },
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Recent playlists' }).click();
  const row = page
    .getByRole('dialog', { name: 'Recent playlists' })
    .getByRole('button', { name: /Track 20 of 30/ });
  const box = (await row.boundingBox())!;
  const x = box.x + 40;
  const y = box.y + box.height / 2;
  // A person's double-click: the menu is gone before the second click, which
  // lands on the Playlist under it.
  await page.mouse.click(x, y);
  await expect(page.getByRole('region', { name: 'Playlist' }).locator('.ui-row')).toHaveCount(30);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await expect(page.getByRole('region', { name: 'Player' })).toContainText('track20');
  await page.waitForTimeout(300);
  await expect(page.getByRole('region', { name: 'Player' })).toContainText('track20');

  await page.request.delete('/api/playlist?lang=en');
  for (const r of await (await page.request.get('/api/recent?lang=en')).json()) {
    await page.request.delete(`/api/recent/${r.id}`);
  }
});
