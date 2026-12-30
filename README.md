# Tweakable Audio Player

A desktop music player for local audio files and online radio streams, with stream recording,
built as a **Tweakable app** on the **Tweakable Desktop** Kit (major 1): the user reshapes it by
asking the Tweakable Assistant.

- **A playlist** built by dropping audio files, folders or `.m3u` / `.pls` files: tags read on add,
  drag to reorder, multi-select, an Info dialog with every tag and "Remove ID3 tags".
- **A player** with album art (embedded, or the cover image in the track's folder), seeking, volume,
  ReplayGain (track or album, from the files' tags), and the last track and position remembered.
- **Online radios** in a Streams list grouped by separators, each with its own image (`.pls` /
  `.m3u` links with fallback mirrors, HLS streams, the in-stream "Artist - Title" shown).
- **Stream recording** to a file, with a "Continue recording?" check every 30 minutes.
- Global media shortcuts, "Open with" for audio and playlist files, a tray icon, light and dark
  themes with an optional aurora effect, in English, French, German, Spanish and Japanese.

A paid app: a 14-day trial, then Tweakable Pro.

This README describes the app as shipped. The app is malleable: once its user reshapes it, the code
is the truth and this README can differ from it (the Assistant keeps `AGENTS.md` in step, not this
file).

## Getting it

Download it from
[its page on the Tweakable website](https://tweakable.app/kits/tweakable-desktop/apps/tweakable-audio-player):
with the Kit, or the app alone for an installed Tweakable Desktop.
To install an app file, double-click it, or use the Assistant's Settings > Global >
Apps > "Import an app...". It starts with an empty playlist and no streams.

## Layout

A full-stack SvelteKit (adapter-node) app in TypeScript, with its own Node backend, its own SQLite
database (`data.db`, on `node:sqlite`) and its own Electron main process.

- `tweakable.json` - the manifest (identity `tweakable-audio-player`, target Kit, build / run
  contract, paid).
- `electron/` - the main process (the window, the backend's supervision, the tray, the global media
  shortcuts, native dialogs).
- `src/` - the page (`src/routes/`), the components (`src/lib/client/`: Streams list, Playlist,
  Player) and the backend (`src/lib/server/`: the playlist and its tags, the streams, the recorder,
  covers, settings).
- `AGENTS.md` - the guide the Tweakable Assistant reads; read it before changing the app.

## Development

Run it from source on a checkout of the
[Tweakable Desktop](https://github.com/tweakableapp/tweakable-desktop) core (an unpackaged core), from the
core's folder:

```sh
KIT_APP_DIR=<this folder> npm start
```

Without a core, `npm install` then `npm run dev` serves the app in a browser - without the Electron
side: no titlebar actions, tray, global media shortcuts, folder picker or Assistant.

An app installer for an installed Kit is built and signed with the core's tools:
`npm run app:linux -- --app <this folder>`, then `npm run app:sign`.

Checks:

```sh
npm run check        # svelte-check
npm run lint         # prettier + eslint
npm test             # unit tests (vitest)
npm run test:e2e     # end-to-end (Playwright; once: npx playwright install chromium)
```

## Contributing

Bug reports and ideas are welcome as issues; questions go to Discussions. Pull requests are not accepted
yet. See [CONTRIBUTING.md](CONTRIBUTING.md), and [SECURITY.md](SECURITY.md) for a security problem.

The code was developed privately: this repository's history starts at the version it was first published
at.

## License

Source-available under the Tweakable License - see [LICENSE](LICENSE) ([LICENSE.fr](LICENSE.fr)).
