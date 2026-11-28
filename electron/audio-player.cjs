// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// electron/audio-player.cjs - the audio player's own main-process pieces, wired
// into main.cjs:
//   - the global media shortcuts: system-wide keys that drive the player even
//     while another app has the focus (Settings > Shortcuts edits them);
//   - the native "choose a folder" dialog (Settings > Recording);
//   - showing a file in the OS file manager (the playlist's "Open folder").
//
// Plain CommonJS, like main.cjs. main.cjs requires this file before the app is
// ready (the Wayland switch below must be set by then), creates the pieces once
// its preferences are read (createAudioPlayer), registers their IPC with its
// own, registers the shortcuts once the window exists, and releases them when
// the app quits.
//==============================================================================

const fs = require('node:fs');
const path = require('node:path');
const { app, dialog, globalShortcut, ipcMain, shell } = require('electron');

/**
 * Accelerators use Electron's syntax ('Control+Alt+num0'); '' = no key for that
 * action.
 */
const MEDIA_ACTIONS = ['playPause', 'stop', 'previous', 'next'];
const DEFAULT_MEDIA_SHORTCUTS = {
  playPause: 'Control+Alt+num0',
  stop: 'Control+Alt+Space',
  previous: 'Control+Alt+Left',
  next: 'Control+Alt+Right',
};

/**
 * A Wayland session: Chromium's own Wayland backend cannot grab keys
 * system-wide, so register them through the desktop's GlobalShortcuts portal
 * (KDE / GNOME). KDE may ask once to confirm them, then lists them in System
 * Settings > Shortcuts. Merged into any enable-features the launcher passed.
 * Must run before app 'ready'.
 */
const WAYLAND_SESSION =
  process.platform === 'linux' &&
  (process.env.XDG_SESSION_TYPE === 'wayland' || !!process.env.WAYLAND_DISPLAY);
if (WAYLAND_SESSION) {
  const features = app.commandLine.getSwitchValue('enable-features');
  app.commandLine.appendSwitch(
    'enable-features',
    features ? `${features},GlobalShortcutsPortal` : 'GlobalShortcutsPortal',
  );
}

/**
 * The audio player's main-process pieces. `prefs` / `savePrefs` are main.cjs's
 * own preferences (app-prefs.json: the shortcuts are kept in
 * `prefs.mediaShortcuts`); `getMainWindow` returns the app window (or null).
 */
function createAudioPlayer({ prefs, savePrefs, getMainWindow }) {
  // Per action, after the last registration: 'ok' | 'taken' (another app owns
  // the key, or it is not a valid key) | 'off' (no key set) | 'paused'
  // (Settings is capturing a new key).
  let shortcutStatus = {};

  const appWindow = () => {
    const win = getMainWindow();
    return win && !win.isDestroyed() ? win : null;
  };

  function mediaShortcuts() {
    const saved =
      prefs.mediaShortcuts && typeof prefs.mediaShortcuts === 'object' ? prefs.mediaShortcuts : {};
    const out = {};
    for (const a of MEDIA_ACTIONS) {
      out[a] = typeof saved[a] === 'string' ? saved[a] : DEFAULT_MEDIA_SHORTCUTS[a];
    }
    return out;
  }

  function shortcutsState() {
    return { keys: mediaShortcuts(), defaults: DEFAULT_MEDIA_SHORTCUTS, status: shortcutStatus };
  }

  // A key press is relayed to the page ('media:command'), where the Player does
  // what its own button does.
  function sendMediaCommand(action) {
    appWindow()?.webContents.send('media:command', action);
  }

  function registerShortcuts() {
    globalShortcut.unregisterAll();
    shortcutStatus = {};
    const keys = mediaShortcuts();
    for (const action of MEDIA_ACTIONS) {
      const accel = keys[action];
      if (!accel) {
        shortcutStatus[action] = 'off';
        continue;
      }
      let ok = false;
      try {
        ok = globalShortcut.register(accel, () => sendMediaCommand(action));
      } catch (err) {
        console.warn(`[app] global shortcut ${accel} is not a valid key:`, err && err.message);
      }
      shortcutStatus[action] = ok ? 'ok' : 'taken';
      if (!ok) console.warn(`[app] global shortcut ${accel} (${action}) could not be registered`);
    }
    console.log(
      `[app] global shortcuts (electron ${process.versions.electron}, ${
        WAYLAND_SESSION ? 'wayland portal' : process.platform
      }):`,
      JSON.stringify(shortcutStatus),
    );
  }

  // Settings captures a new key: release them all meanwhile, so the combination
  // being typed reaches the page (a grabbed key never does) instead of driving
  // the player.
  function suspendShortcuts(on) {
    if (on) {
      globalShortcut.unregisterAll();
      for (const a of MEDIA_ACTIONS) shortcutStatus[a] = 'paused';
    } else {
      registerShortcuts();
    }
    return shortcutsState();
  }

  function setShortcut(action, accel) {
    if (!MEDIA_ACTIONS.includes(action)) return shortcutsState();
    const next = typeof accel === 'string' ? accel.trim() : DEFAULT_MEDIA_SHORTCUTS[action];
    prefs.mediaShortcuts = { ...mediaShortcuts(), [action]: next };
    savePrefs();
    registerShortcuts();
    return shortcutsState();
  }

  // At quit: free the keys for another player right away. Never blocks the
  // quit.
  function releaseShortcuts() {
    try {
      globalShortcut.unregisterAll();
    } catch {
      /* the app is quitting anyway */
    }
  }

  function registerIpc() {
    // Global media shortcuts (Settings > Shortcuts): the keys + whether each
    // one registered.
    ipcMain.handle('shortcuts:get', () => shortcutsState());
    ipcMain.handle('shortcuts:set', (_e, action, accel) => setShortcut(action, accel));
    ipcMain.handle('shortcuts:suspend', (_e, on) => suspendShortcuts(!!on));
    // Show a file in the OS file manager (its folder opened, the file selected
    // where supported): the playlist's "Open folder". Only the app window may
    // ask, only for an existing absolute path; true if it was asked.
    ipcMain.handle('shell:show-item', (e, filePath) => {
      const win = appWindow();
      if (!win || e.sender !== win.webContents) return false;
      if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || !fs.existsSync(filePath)) {
        return false;
      }
      shell.showItemInFolder(filePath);
      return true;
    });
    // The native "choose a folder" dialog (Settings > Recording): the chosen
    // absolute path, or null if cancelled. `opts.defaultPath` opens it there,
    // `opts.title` titles it.
    ipcMain.handle('dialog:pick-folder', async (_e, opts) => {
      const res = await dialog.showOpenDialog(appWindow() ?? undefined, {
        title: (opts && typeof opts.title === 'string' && opts.title) || undefined,
        defaultPath:
          (opts && typeof opts.defaultPath === 'string' && opts.defaultPath) || undefined,
        properties: ['openDirectory', 'createDirectory'],
      });
      return res.canceled ? null : res.filePaths[0] || null;
    });
  }

  return { registerIpc, registerShortcuts, releaseShortcuts };
}

module.exports = { createAudioPlayer };
