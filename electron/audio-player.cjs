// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// electron/audio-player.cjs - the audio player's own main-process pieces, wired
// into main.cjs:
//   - the global media shortcuts: system-wide keys that drive the player even
//     while another app has the focus (Settings > Shortcuts edits them). They
//     are defined here and held by electron/global-shortcuts.cjs, like every
//     global shortcut of the app;
//   - the native "choose a folder" dialog (Settings > Recording);
//   - showing a file in the OS file manager (the playlist's "Open folder").
//
// Plain CommonJS, like main.cjs. main.cjs creates the pieces once its
// preferences are read and its global shortcuts exist (createAudioPlayer), and
// registers their IPC with its own.
//==============================================================================

const fs = require('node:fs');
const path = require('node:path');
const { dialog, ipcMain, shell } = require('electron');

/**
 * The media actions and their default keys, in Electron's accelerator syntax
 * ('Control+Alt+num0').
 */
const DEFAULT_MEDIA_SHORTCUTS = {
  playPause: 'Control+Alt+num0',
  stop: 'Control+Alt+Space',
  previous: 'Control+Alt+Left',
  next: 'Control+Alt+Right',
};

/**
 * The audio player's main-process pieces. `prefs` / `savePrefs` are main.cjs's
 * own preferences (app-prefs.json); `getMainWindow` returns the app window (or
 * null); `globalShortcuts` is main.cjs's (electron/global-shortcuts.cjs);
 * `t(en, fr, de, es, ja)` is main.cjs's translation.
 */
function createAudioPlayer({ prefs, savePrefs, getMainWindow, globalShortcuts, t }) {
  const appWindow = () => {
    const win = getMainWindow();
    return win && !win.isDestroyed() ? win : null;
  };

  // Up to 2.27 the keys were kept in `mediaShortcuts`, by the same action
  // names: carried over once.
  if ('mediaShortcuts' in prefs) {
    if (prefs.mediaShortcuts && typeof prefs.mediaShortcuts === 'object' && !prefs.shortcuts) {
      prefs.shortcuts = { ...prefs.mediaShortcuts };
    }
    delete prefs.mediaShortcuts;
    savePrefs();
  }

  const labels = {
    playPause: () =>
      t(
        'Play / Pause',
        'Lecture / Pause',
        'Abspielen / Pausieren',
        'Reproducir / Pausar',
        '再生/一時停止',
      ),
    stop: () => t('Stop', 'Arrêt', 'Stoppen', 'Detener', '停止'),
    previous: () =>
      t('Previous track', 'Piste précédente', 'Vorheriger Titel', 'Pista anterior', '前の曲'),
    next: () => t('Next track', 'Piste suivante', 'Nächster Titel', 'Pista siguiente', '次の曲'),
  };
  // A key press reaches the page with the action as the shortcut's id
  // (window.tweakable.shortcuts.onPressed), where the Player does what its own
  // button does.
  for (const [action, key] of Object.entries(DEFAULT_MEDIA_SHORTCUTS)) {
    globalShortcuts.define({ id: action, label: labels[action], key });
  }

  function registerIpc() {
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

  return { registerIpc };
}

module.exports = { createAudioPlayer };
