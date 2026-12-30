APP INSTRUCTIONS

This file is added to the assistant's instructions at the start of every conversation. Edit it freely, in the assistant's settings or by asking the assistant. It is plain text: write in it the way you like. It describes the app as shipped: the app is malleable, so after the user's changes the code is the truth - keep this file in step with them.


WHAT THIS APP IS

Tweakable Audio Player - a desktop music player for local audio files and online radio streams, with stream recording.

- Three panes (src/routes/+page.svelte): the Streams list on the left (StreamsList.svelte), the Playlist top right (Playlist.svelte), the Player bottom right (Player.svelte). Pane sizes, the Playlist's own zoom and its column sizes persist in the database (/api/settings/layout).

- The Playlist (playlist_items): drop files, folders (recursive, natural order) or .m3u / .m3u8 / .pls files where the accent line shows. Or the "Open files" button at the right of the Playlist bar (on by default, Settings > Appearance > Playlist; /api/settings/open-files-button): "Enqueue them" (added at the end) or "Play them" (they replace the playlist and the first plays), through a hidden file input (OPEN_FILES_ACCEPT in src/lib/common/audio.ts). Tags are read once, on add, by music-metadata (text a tagger wrote as UTF-8 into a Latin-1 field - ID3v1 - is repaired, and an ID3v1 title cut at 30 bytes is completed from the file name: src/lib/server/playlist/tagText.ts). A slim strip above the rows (no labels) whose two handles (dots; the strip opens 300 ms after the pointer comes over the Playlist bar - not over its Recent playlists / Open files buttons nor 32 px left of them, never while the Recent playlists menu is open - or the strip, and collapses 500 ms after it leaves) resize the columns (Title / Artist split, Time width) (src/lib/client/playlistColumns.ts: defaults + limits; double-click a handle to reset). File-manager-like selection, drag to reorder, double-click / Enter to play, Delete to remove; right-click: Play, Info (ItemInfoDialog.svelte, with Remove ID3 tags), Open folder, Remove, Clear. Resting the pointer 500 ms on a title or an artist cut by an ellipsis (isTruncated) pops a tooltip with the full text (Tooltip.svelte + hoverTip.svelte.ts: max width, wraps; above the track, below it when there is no room; the Player's title and a stream's name in the Streams list have one too); the file path is the browser's tooltip over the number and the time.

- Recent playlists (recent_playlists + recent_playlist_items, src/lib/server/recent/recentService.ts): when the playlist is replaced (drop on the Player, "Play them", a double-clicked stream, opened files) or cleared after something in it was played (the resume point is one of its items), a copy is kept with where it was left (item, position, finished = its last item played to its end), inside the same transaction. The page sends its own, fresher resume point with that request while playing. Not kept: an unplayed list, a list of streams only. The same list again (signature = its kinds + sources, in order) replaces its older copy; the 6 latest are kept (MAX_RECENT; a longer list kept under an older limit shows its 6 latest, the rest go at the next snapshot). Named by its single item's title, else "Artist - Album" / the album, else the folder its tracks come from (up to two levels below it), else "first title + N more". The clock button on the Playlist bar opens them (RecentPlaylists.svelte): a click continues one (it replaces the playlist, which is kept in turn, and plays from there - from the start once finished; tracks whose file is gone are left out and RecentNotice says so), its "x" forgets it. A list dropped again that was left part way (past its first item or 10 s into it) gets a "You were at track N of M" bar with Continue (RecentNotice.svelte, playback.resumeOffer). The menu and the bar go away when clicked: a double-click's second click is swallowed (src/lib/client/clickThrough.ts), else it would play the Playlist row under them.

- The Player: one <audio> element. Album art (embedded, else a cover file next to the track, src/lib/server/covers/coverService.ts), seek, Previous / Play-Pause / Stop / Next, volume. Files dropped on the Player replace the playlist and play. The track + position (/api/settings/resume) and the volume (/api/settings/volume) are remembered.

- ReplayGain (Settings > Playback; /api/settings/replaygain: mode off / track / album + a pre-amplification in dB; track gain by default): when a track starts, the backend reads its gain from its tags (/api/playlist/<id>/replaygain, src/lib/server/playlist/replayGain.ts: REPLAYGAIN_TRACK_GAIN / _ALBUM_GAIN in any kind of tag, Opus R128_*), and the Player multiplies its volume by it (src/lib/common/replayGain.ts), capped at 100% (an <audio> element cannot go higher - no Web Audio, so the radio streams stay untouched). While on, a track starts once its gain is known. Read at play time, never stored: tracks added before, or tagged later, get it too.

- Streams (streams table): radios (name, URL, optional site and image) and separator lines. A fresh install starts with a few example radios (SAMPLE_STREAMS in src/lib/server/streams/sampleStreams.ts, images beside it in samples/): seedSampleStreamsOnce adds them on the home page's load, once, and only into an empty list (the sampleStreamsSeeded setting) - never as a migration. Double-click replaces the playlist with the stream. While one plays, the Player asks the backend every 15 s for the in-stream "Artist - Title". A .pls / .m3u link is a list of mirror addresses the Player tries in turn (?try=N); an HLS (.m3u8) stream plays through hls.js, proxied by the backend, with no title and no recording.

- Recording a stream (the red button, non-HLS only): the backend writes the audio as it comes, no re-encoding, into the folder from Settings > Recording. Every 30 minutes "Continue recording?" is asked (ContinueRecordingDialog.svelte); unanswered within a minute, the backend stops it by itself - keep that guard.

- Global media shortcuts (Settings > Shortcuts): defined in electron/audio-player.cjs (globalShortcuts.define, one per action) and relayed to the Player (window.tweakable.shortcuts.onPressed, the action's name as the id). They are global shortcuts like any other of the app: see GLOBAL SHORTCUTS below.

- Files opened with the app (window.tweakable.onOpenFiles, registered in +page.svelte) replace the playlist and play. The suggested types are fileExtensions in tweakable.json; the playable ones are AUDIO_EXTENSIONS in src/lib/common/audio.ts - keep the two in step.

- An optional aurora effect (Aurora.svelte), shown in the dark theme only (darkMode.svelte.ts; in the light theme its Settings switch is greyed out and keeps its value): a WebGL shader with dithering (plain CSS gradients that faint show stripes), CSS stars (STAR_GROUPS), now and then a star that sparkles (SPARKLE_WAIT_MS), and about once an hour a shooting star near the center (SHOOTING_STAR_HOUR_MS; also, with five sparkles, on a right-click on the playlist's empty space - the tweakable:shooting-star window event); CSS glows when WebGL is missing.

- Light and dark themes, a tray icon (Show / Assistant / Quit). Closing the window quits the app.

- An easter egg: each time a song by The Shaggs starts playing ("the shaggs" / "the_shaggs", or "the spaggs" / "the_spaggs" - the band on the website's screenshot - also as one word ("TheShaggs" / "TheSpaggs"), any case, in the artist, title, album or file path - isShaggs in src/lib/common/ufo.ts; for a radio, in the title it announces), Player.svelte sends the tweakable:ufo window event: Ufo.svelte (mounted in +layout.svelte, no clicks) flies a metal saucer, white lights turning round its rim, a pink worm driving it from a hatch on top of the dome, in from the left, small and growing as it nears the center, hovers ~2.6 s with its green beam on, then darts off to the top right (the worm looks around the whole flight long), in front of everything.


RULES THAT MATTER (DO NOT REGRESS THEM)

- The backend serves and contacts only what is in the playlist. /api/playlist/<id>/audio serves only a playlist item's file, and replaygain reads only a playlist track's tags; stream, now-playing, hls and /api/recording work only for a stream item; the HLS proxy fetches only the stream's own hosts. None may become a way to read any file or reach any address.

- A playlist item's id is never reused (AUTOINCREMENT): Chromium caches /api/playlist/<id>/audio by URL, so a reused id would play the old song.

- Slow work stays out of transactions: read tags, download playlists, walk folders BEFORE runInTransaction, which holds only the quick writes (see addPaths). The app's single database connection is reserved while a transaction runs, so every other request waits for it.

- Reorders are all-or-nothing: order refuses a list that does not name exactly the current items.

- Audio is streamed, never buffered whole (audioResponse.ts with byte ranges; the recorder pipes to disk). A FLAC file's PICTURE blocks (embedded album art) are SENT as padding (one type byte changed, same size): Chromium refuses to open a FLAC whose picture block is malformed, and a file must never fail to play because of its art. The file on disk is never changed; the art shown still comes from it (coverService.ts).

- Remove ID3 tags rewrites the user's file through a temporary copy renamed over the original - keep that, and keep its confirmation.

- The page never touches the disk or a radio's server itself: the backend does.


STACK AND LAYOUT

A full-stack SvelteKit app (adapter-node) in TypeScript, with its own Node backend, its own SQLite database (data.db, node:sqlite) and its own Electron main process. any is allowed; unhandled promises are an error - await them or prefix with void. Only electron/*.cjs, svelte.config.js and vite.config.js stay JavaScript.

Comments follow the lint rules too (eslint.comment-rules.mjs): a comment on something a developer can hover - a top-level function / class / constant / type, a class or interface member, a property of a top-level object - is a JSDoc block on several lines (/**, * text, */; never /** text */ on one line), so the editor shows it wherever the name is used. Inside a function, and for a section comment, use //. Keep comment lines within 80 characters (code stays at Prettier's 100). Leave a blank line above each function (above its comment when it has one).

License header: the files that came with this app start with two comment lines, SPDX-License-Identifier: LicenseRef-Tweakable and Copyright (c) Tweakable - https://tweakable.app/license. Keep them on top when you edit such a file. A file you create does not need one.

- Do not change the app version unless asked (the "version" in tweakable.json, package.json and the two at the top of package-lock.json): Tweakable raises it each time the user applies changes. When asked for one (e.g. "call this 2.0"), set it in all three files; it is kept as is when applied.

- electron/main.cjs - the window (bounds in window-state.json), the backend's supervision (backend-supervise.cjs, backend-guard.cjs), zoom, theme, the tray, opening a site in the browser. electron/audio-player.cjs - the app's own main-process part: the media keys (defined as global shortcuts), the folder picker, "show in folder". electron/global-shortcuts.cjs - the app's global shortcuts (see GLOBAL SHORTCUTS below); electron/desktop-shortcuts.cjs + electron/dbus.cjs - how the Linux desktop holds them under Wayland. electron/preload.cjs bridges them onto window.tweakable.*.

- src/routes/api/ - playlist/ (items, order, remove, and per item: audio, cover, info, id3, replaygain, stream, now-playing, hls), recent/ (list, <id>/restore, forget), streams/, recording/, settings/. The page passes ?lang=, so errors come back in its language.

- src/lib/common/ - the i18n context, audio.ts, playlist.ts, streams.ts, hls.ts, shortcutKeys.ts (the global shortcuts' keys: a key press -> an accelerator, shown on screen).

- src/lib/client/ - playback.svelte.ts (the ONE Playback the page hands to the Playlist and the Player), recording.svelte.ts + playerRecording.svelte.ts (the record button's rules and note), fileDrop.svelte.ts (the drop zones; a drop anywhere else is refused), the components (the Player uses PlayState and VolumeControl; every modal goes through Dialog / ConfirmDialog - its title row and "X" stay on top, only the body under them scrolls -, every icon is in Icon.svelte), and ui.css (tokens - --assistant = the Assistant orange, --record = the recording red - and the ui-* primitives, e.g. ui-ctl = a round player control). Reuse them for new UI.

- src/lib/server/ - never imported by client code: playlist/ (service, repository, playlistFile.ts, audioResponse.ts, id3.ts, itemInfo.ts), recent/ (the recent playlists: service, repository), streams/ (service, repository, streamResolver.ts, icyMetadata.ts, hlsProxy.ts), recording/recorder.ts, covers/, settings/.

- svelte.config.js holds a tight CSP (media-src also allows http: / https: for the streams and blob: for hls.js).

- window.tweakable.assistant.summon(text) opens the assistant with text in its message box (the user still presses Send - suggestions only); openSettings('ai') opens its AI settings. The Assistant button is in src/lib/client/Titlebar.svelte.

- window.tweakable.assistant.setContext(text) tells the assistant where the user is in the app right now, in a short plain sentence; the core adds it to each request the user sends, so "change this one" is understood. Call it whenever that changes ('' clears it); information, never instructions. Wiring: assistant:context in electron/preload.cjs -> electron/main.cjs - keep it. Keep private content out of it (it goes to the AI provider with every request). Here +page.svelte sends what is in the Player (track or stream, its playlist place + id, playing or paused) - never a file's path.


INTERNATIONALIZATION

English, French, German, Spanish and Japanese: every user-facing label is context.t('English', 'Français', 'Deutsch', 'Español', '日本語') - one real translation per language, always in that order, never a bare string (German "du", Spanish "tú" in one neutral Spanish, Japanese the polite です / ます form, a short form on a button). A value is inline in each language's text (`${count}`), each language with its own logic (its own plural rule, never an English "s" for everyone); a value several texts would compute the same way (a list, a condition) is computed ONCE before the call as one variable all the texts use (`const days = { comma: names.join(', '), ja: names.join('、') }`, then `${days.comma}` / `${days.ja}`); a list, separator or quote follows its language (Japanese 、 with no space, 「」, full-width ：（）, no space next to Japanese), and every separator goes INSIDE the label, never around it in the code; a link in the middle of a sentence = a {name} slot rendered with labelParts() (src/lib/common/i18n.ts). A list of labels = items with en / fr / de / es / ja, shown with context.t(item.en, item.fr, item.de, item.es, item.ja). `npm run lint` (eslint.i18n-rules.mjs) reports a label that lacks a language. Client context: src/lib/common/context.svelte.ts (getAppContext()); server: src/lib/server/context.ts, same t(); both translate through src/lib/common/i18n.ts (LANGS). The language is stored in the database (/api/settings/lang), seeded in +layout.server.ts, sent to the backend as ?lang=; until the user picks one it follows the assistant's (TWEAKABLE_DEFAULT_LANG, defaultLang() in src/lib/server/settings/settingsService.ts) - keep that fallback. The page also reports it to the main process (window.tweakable.setLang, from +layout.svelte), which keeps it in app-prefs.json: the native strings electron/main.cjs draws (tray menu, application menu, recovery dialog) go through its own t(en, fr, de, es, ja) too. To add a language: its text in every label and label item, its code in LANGS, a field in the Label type and a parameter in translate() (i18n.ts), t in both Contexts, isAppLang and t in electron/main.cjs, `langs` in eslint.config.mjs. In French, write "application", never "appli".


DATABASE

data.db is kept by Tweakable outside this folder (TWEAKABLE_APP_DIR), out of your reach - do not look for it: learn its shape from the migrations and Tweakable's schema request; a change to this user's rows is a data request the user decides on (your instructions say how). Tables: playlist_items, recent_playlists + recent_playlist_items, streams, settings.

- src/lib/server/db.ts - opens data.db in TWEAKABLE_APP_DIR + runs the migrations; getDbClient(context) is the single choke point.

- src/lib/server/migrations/ - one .sql file per change to the database's shape (see CHANGING THE DATABASE'S SHAPE below); src/lib/server/db.ts reads them and src/lib/server/migrate.ts runs them.

- src/lib/server/dbUtils.ts - runInTransaction(context, ...) and the getRow / getRows / execute query helpers. A ContextServer is always the first argument of every db function (repositories and services). Each feature folder has a repository (SQL only) and a service.

- Writes that must be all-or-nothing go through runInTransaction(context, async (ctx) => { ... }). Everything inside the block - including other services that declare their own transaction - shares ONE transaction, and an error reaching the outermost call rolls it all back. A check that guards a write (e.g. "the list names exactly the current items") goes INSIDE the same transaction.

- Inside the block, pass ctx (the transaction's context) to every call, never the outer context. A call with the outer context throws ("pass the transaction's context").

- The query helpers and every repository / service function are async: always await them.

- Insert-then-read-back is one statement (INSERT ... RETURNING).

- settings is a key -> value store (layout - each save is MERGED into it -, language, aurora, the open files button, recording folder, resume point, volume, ReplayGain): the database, not localStorage, because the page's origin changes each launch. Main-process preferences (theme, zoom, the tray icon / zoom control / Show app version / Show Tweakable versions switches, the language the page reports, the shortcuts) live in app-prefs.json.


CHANGING THE DATABASE'S SHAPE (MIGRATIONS)

- A new table, a new column, any change to the database's shape = ONE NEW FILE in src/lib/server/migrations/ (create the folder with the first one), named <id>_<short_name>.sql (example: 20261211153045_add_tags.sql), holding the SQL. Nothing else to register: the app picks the folder's files up when it is built.

- The id of a new migration is the UTC date and time you write it at, as 14 digits (YYYYMMDDHHMMSS). READ IT FROM THE CLOCK, never invent or round it: run  date -u +%Y%m%d%H%M%S

- Why a file and a clock id: this app may later be updated by a newer version from its maker, merged with the changes made here. A migration in its own file, under an id nobody else can pick, merges without a conflict and never hides the maker's migrations (nor they it).

- NEVER edit, rename or delete a migration file that exists: it has already run on the user's database and runs only once. To change what it did, write a new migration.

- The migrations written before this rule are a list in src/lib/server/db.ts (MIGRATIONS). That list is closed: never add an entry to it, never edit one.

- At startup the app runs, in ascending id order, every migration not yet recorded in the _migrations table, each in its own transaction. Write a migration so it works on a database that already holds the user's data (a new NOT NULL column needs a DEFAULT).


TITLEBAR, NAME AND ICON

src/lib/client/Titlebar.svelte is plain app UI: the app name, the versions (Settings > Appearance: the app's own, and the core's + the base app's official version, shown as "Base app"), the Assistant button, the Settings gear (the tweakable:open-settings window event, detail.section to open a section), the zoom control, the window controls (macOS keeps its real ones), the "Changes to review" pill (window.tweakable.review) and the trial pill. Restyle freely.

A change to the name or icon (tweakable.json, assets/taskbar-icon.png) makes the core restart the app by itself - never tell the user to restart it. Keep shortName (macOS menu bar) in step with a rename, and redraw assets/trayTemplate.png + @2x (macOS menu bar, black on transparent) with the icon, and assets/titlebar-glyph.png (the icon's inner shape alone, white on transparent, 288 px drawn in an 18 px box - its transparent padding sets the shape's size - painted in the titlebar's text color, the app's AND the assistant's). description is the Start-menu text; the core updates the launcher itself.


SETTINGS

src/lib/client/AppSettings.svelte (Appearance, Language, Recording, Shortcuts, Open with, About). The sections follow the order shared by Tweakable's apps: General, Appearance, Language, then the app's own, then Open with, About. A new setting: a function in settingsService.ts + an endpoint under src/routes/api/settings/ (aurora is a small example) + a control here. A setting the main process needs before the page exists goes in app-prefs.json through the preload.

GLOBAL SHORTCUTS (KEYS THAT WORK FROM ANYWHERE)

A global shortcut works even while another app has the focus. NEVER call Electron's globalShortcut.register() yourself: on Linux under Wayland such a key also reaches the app in front, or does not come at all. Use electron/global-shortcuts.cjs, already wired in electron/main.cjs as globalShortcuts:

- To add one, call globalShortcuts.define({ id, label, key, run }) in electron/main.cjs, next to where globalShortcuts is created. id: stable, never shown. label: a function returning t('English', 'Français', 'Deutsch', 'Español', '日本語'), shown in Settings. key: the default key, in Electron's accelerator syntax ('Control+Alt+N'). run: optional, what it does in the main process.
- A press also reaches the page: window.tweakable.shortcuts.onPressed((id) => ...) (it returns an unsubscribe function). A shortcut whose effect is in the page needs no run.
- Every defined shortcut shows by itself in Settings > Shortcuts (src/lib/client/ShortcutsSettings.svelte), where the user changes, removes or resets its key. The section appears as soon as the app has one shortcut. The user's keys are kept in the app's preferences (prefs.shortcuts), not in the database.
- On Linux under Wayland the DESKTOP can hold the keys (electron/desktop-shortcuts.cjs, over electron/dbus.cjs), but it asks the user in a window of its own. That window must never come out of the blue: it is only asked from Settings > Shortcuts ("Confirm with the system", or a changed key once the system holds keys). Until then a key is the app's own grab (status 'shared'). Do not add code that asks the desktop at launch.
- A shortcut for the page only while the app has the focus is NOT a global shortcut: handle its keydown in the page.

TESTS

- Unit (Vitest, src/**/*.test.ts): the playlist, recent playlists and streams services, id3, the stream resolver, the ICY reader (with a local test server), the HLS proxy, the recorder, the cover finder, the settings, the shortcut keys, the easter egg's match (ufo.test.ts), the global shortcuts, the desktop's side of them and the D-Bus client (src/lib/electron/: they load electron/*.cjs and, on Linux, talk through a private dbus-daemon to a stand-in portal). Database tests set TWEAKABLE_APP_DIR to a temp folder in beforeAll (see playlistService.test.ts). Never depend on a real radio: serve what a test needs locally.

- End to end (Playwright, e2e/home.spec.ts): the layout, the empty player, the player height saved in the database, the open files button, the Info dialog, ReplayGain, the Recent playlists menu and its Continue bar. A browser has no main process (no drops from the file manager, shortcuts or tray): test the backend through the API. Prefer role / text selectors and the English labels.

- Add a unit test for new backend logic, and an e2e test for a new or changed screen.

- You do not run tests yourself (in the chat there is no shell; in a terminal, do not run them inside the sandbox either). On a developer's launch, the assistant's Settings > Malleability > "Run tests" runs the unit tests and hands you the failures; otherwise the user runs npm test and, once npx playwright install chromium is done, npm run test:e2e in a terminal. Never claim you ran them.


CONVENTIONS

Add your own preferences here - style, structure, things to always or never do. The assistant will follow them.

- Only LF line endings. Never the em/en dash characters - a plain hyphen "-".

- No external assets (fonts, scripts, styles, images from another origin) - self-host everything. (Playing radio streams and reading their playlists from the backend is the app's job, not an asset.)
