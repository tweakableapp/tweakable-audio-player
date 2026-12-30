<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // Player.svelte - the bottom-right panel: the album art, the current track, a
  // progress bar, the playing controls and the volume.
  //
  // It plays the playlist item the shared Playback (playback.svelte.ts) points
  // to:
  //   - a track: streamed by the app's backend (/api/playlist/<id>/audio,
  //     seekable); its tags come from the playlist, its cover from
  //     /api/playlist/<id>/cover (embedded in the file, else the cover image in
  //     its folder);
  //   - an online stream (from the Streams list): played from its http(s)
  //     address, through /api/playlist/<id>/stream, which redirects to it - or,
  //     for a .pls / .m3u playlist link, to an address listed in it; when one
  //     fails, the next listed one is tried (?try=N). It is live: no end ("∞"),
  //     no seeking, the time shown is how long it has been playing; Stop drops
  //     the connection, and Play connects again (to the live point, not where
  //     it stopped).
  //     While it plays, what it is playing ("Artist - Title", sent by most
  //     radios) is asked of the backend every 15 s
  //     (/api/playlist/<id>/now-playing, see icyMetadata.ts) and shown as the
  //     title, with the stream's name under it. Its album art is the image set
  //     on the stream in the Streams list (Set image...), if any
  //     (/api/playlist/<id>/cover too).
  //     An HLS stream (".m3u8") is played with hls.js instead, its playlists
  //     and segments fetched through the backend (/api/playlist/<id>/hls, see
  //     hlsProxy.ts); it has no "Artist - Title" and can't be recorded (no
  //     record button).
  //
  // Audio files and/or folders dropped on this panel - or a stream dragged from
  // the Streams list - REPLACE the playlist, and the first track plays at once
  // (the Playlist panel, instead, adds a drop where it lands).
  //
  // One <audio> element does the playing; the UI follows its events (play,
  // pause, timeupdate...) rather than keeping its own idea of the state, so it
  // can never drift from what is heard.
  // Next / Previous move through the playlist; Previous first restarts a track
  // past its first 3 seconds. When a playlist track ends, the next one starts;
  // the playlist's end stops.
  // A click on the cover shows it maximized (CoverViewer).
  // Resting the pointer on the title, when cut, shows it whole in a tooltip
  // (Tooltip.svelte, after hoverTip.svelte.ts's delay), wrapped on several
  // lines when long; it closes when the title changes.
  // On the right of the title, its state (PlayState.svelte): "Playing" (with
  // small animated bars), "Paused" or "Stopped". "Playing" waits for the
  // element's "playing" event, so it only shows once sound really comes out;
  // until then (a track starting, a stream connecting or buffering),
  // "Loading..." shows.
  //
  // What is playing, and where in a track, is remembered (/api/settings/resume,
  // saved at least every 5 s of play, and on pause / seek / stop): at the next
  // launch, the Playback hands it back with `autoplay` false, so it is shown -
  // tags, album art - paused where it was (an online stream stays disconnected
  // until Play, like a stopped one).
  //
  // The volume and mute (VolumeControl.svelte) are remembered too
  // (/api/settings/volume, saved shortly after they change; seeded from the
  // page's server load as `initialVolume`).
  //
  // ReplayGain (Settings > Playback, replayGain.ts): a track's gain, read from
  // its tags by the backend (/api/playlist/<id>/replaygain) as it starts,
  // multiplies the volume, so every track plays at the same loudness; the
  // slider keeps showing the user's own level. While on, a track starts once
  // its gain is known (no loud first instant). Turned on mid-track, it applies
  // at once. Settings changes come live (the tweakable:replaygain-changed
  // window event); seeded from the page's server load as `initialReplayGain`.
  //
  // An online stream can be recorded to a file: the red button after Next,
  // hidden while the stream is stopped (the file goes to the folder chosen in
  // Settings > Recording; without one, the button opens that setting). While it
  // records, the button turns solid red and a "REC 1:23" badge shows how long.
  // Every 30 minutes "Continue recording?" is asked (ContinueRecordingDialog);
  // unanswered, the recording stops.
  // Stop, or playing another item, stops the recording too; pausing does not.
  // The recording runs in the backend, over its own connection (see
  // playerRecording.svelte.ts, recording.svelte.ts and recorder.ts).
  //============================================================================

  import { onDestroy, onMount, untrack } from 'svelte';
  import { getAppContext } from '$lib/common/context.svelte';
  import { formatTime } from '$lib/common/audio';
  import { isHlsUrl } from '$lib/common/hls';
  import { isShaggs } from '$lib/common/ufo';
  import {
    DEFAULT_REPLAYGAIN,
    replayGainFactor,
    sanitizeReplayGainSettings,
    type ReplayGain,
    type ReplayGainSettings,
  } from '$lib/common/replayGain';
  import type HlsType from 'hls.js';
  import type { Playback, PlaySource } from './playback.svelte';
  import { FileDropZone, pathsOf } from './fileDrop.svelte';
  import Icon from './Icon.svelte';
  import VolumeControl from './VolumeControl.svelte';
  import CoverViewer from './CoverViewer.svelte';
  import PlayState, { type PlayStateKind } from './PlayState.svelte';
  import { PlayerRecording } from './playerRecording.svelte';
  import ContinueRecordingDialog from './ContinueRecordingDialog.svelte';
  import Tooltip from './Tooltip.svelte';
  import { HoverTip } from './hoverTip.svelte';

  const {
    playback,
    initialVolume,
    initialReplayGain,
  }: {
    playback: Playback;
    initialVolume?: { level: number; muted: boolean };
    initialReplayGain?: ReplayGainSettings;
  } = $props();
  const context = getAppContext();

  interface Track {
    title: string;
    artist: string;
    album: string;
    /**
     * Object URL of the cover image, or '' if there is none.
     */
    artUrl: string;
    /**
     * An online stream: live, no end.
     */
    live: boolean;
    /**
     * An HLS stream (".m3u8"): played with hls.js, from `src` (the backend's
     * /hls).
     */
    hls: boolean;
    /**
     * What the <audio> element plays.
     */
    src: string;
  }

  let audio: HTMLAudioElement | undefined = $state();
  let track: Track | null = $state(null);
  let errorMsg = $state('');
  /**
   * An online stream's current track ("Artist - Title"), or '' while unknown.
   */
  let nowPlaying = $state('');
  /**
   * The album art is shown maximized (CoverViewer); it closes by itself if the
   * art goes away.
   */
  let coverOpen = $state(false);

  /**
   * Mirrors of the <audio> element's state, updated from its events (whether it
   * is playing: playback.playing, also shown by the Playlist).
   */
  let position = $state(0);
  let duration = $state(0);
  /**
   * Paused by the user (the Pause button), or restored mid-track at launch:
   * "Paused" is shown.
   * Not when stopped, or at the end ("Stopped").
   */
  let paused = $state(false);
  /**
   * A stream stopped with the Stop button (disconnected): no record button
   * until it plays again.
   */
  let stopped = $state(false);
  /**
   * Asked to play, not playing yet: "Loading..." is shown (not "Stopped" for an
   * instant).
   */
  let starting = $state(false);
  /**
   * Sound is really coming out: the element's "playing" event, not just "play"
   * (a stream may take a second or two to connect). False again while it
   * buffers ("waiting"), pauses, ends or is emptied. "Playing" is only shown
   * then.
   */
  let audible = $state(false);

  // svelte-ignore state_referenced_locally
  let volume = $state(initialVolume?.level ?? 70);
  // svelte-ignore state_referenced_locally
  let muted = $state(initialVolume?.muted ?? false);

  // --- ReplayGain (replayGain.ts) ---
  // svelte-ignore state_referenced_locally
  let rgSettings: ReplayGainSettings = $state(initialReplayGain ?? { ...DEFAULT_REPLAYGAIN });
  /**
   * The gains of the track being played; null for an online stream, or while
   * not known yet.
   */
  let rgGain: ReplayGain | null = $state(null);
  const rgFactor = $derived(replayGainFactor(rgGain, rgSettings));

  onMount(() => {
    const onChange = (e: Event) =>
      (rgSettings = sanitizeReplayGainSettings((e as CustomEvent).detail));
    window.addEventListener('tweakable:replaygain-changed', onChange);
    return () => window.removeEventListener('tweakable:replaygain-changed', onChange);
  });

  /**
   * The ReplayGain of playlist track `itemId` (null if it can't be had: it
   * then plays as it is). Gives up after 2 s (a file on a slow drive).
   */
  async function fetchReplayGain(itemId: number): Promise<ReplayGain | null> {
    try {
      const res = await fetch(`/api/playlist/${itemId}/replaygain`, {
        signal: AbortSignal.timeout(2000),
      });
      return res.ok ? ((await res.json()) as ReplayGain) : null;
    } catch {
      return null;
    }
  }

  // The element's volume: the user's level times the ReplayGain factor, up to
  // 100% (the most an <audio> element gives).
  $effect(() => {
    if (!audio) return;
    audio.volume = Math.min(1, (volume / 100) * rgFactor);
    audio.muted = muted;
  });

  const time = (s: number) => formatTime(s) || '0:00';

  function releaseArt() {
    if (track?.artUrl) URL.revokeObjectURL(track.artUrl);
  }
  onDestroy(releaseArt);

  /**
   * --- An HLS stream: hls.js feeds the <audio> element (Media Source) ---
   */
  let hls: HlsType | null = null;
  /**
   * The element's currentTime when an HLS stream started (hls.js starts it near
   * the live point, not at 0), so the time shown is how long it has been
   * playing, like other streams.
   */
  let hlsTimeBase = NaN;

  async function startHls(src: string, id: number) {
    destroyHls();
    // Loaded on first use (and only in the page: hls.js needs the browser).
    const { default: Hls } = await import('hls.js');
    if (id !== loadId || !audio) return; // another item was started meanwhile
    // No Web Worker: hls.js would start it from a blob: script, which the CSP
    // (svelte.config.js) rightly refuses; demuxing audio alone is light work
    // for the page.
    const instance = new Hls({ liveDurationInfinity: true, enableWorker: false });
    hls = instance;
    hlsTimeBase = NaN;
    instance.on(Hls.Events.ERROR, (_event, data) => {
      // hls.js retries by itself first; a fatal error means it gave up.
      if (data.fatal && hls === instance) streamFailed();
    });
    instance.loadSource(src);
    instance.attachMedia(audio);
    startPlaying();
  }

  function destroyHls() {
    hls?.destroy();
    hls = null;
  }
  onDestroy(destroyHls);

  /**
   * Whether the element is connected to the current item (a stopped stream is
   * not).
   */
  const connected = () => (track?.hls ? hls != null : !!audio?.getAttribute('src'));

  /**
   * Connect the element to the current item and play it.
   */
  function connectAndPlay() {
    if (!audio || !track) return;
    if (track.hls) void startHls(track.src, loadId);
    else {
      audio.src = track.src;
      startPlaying();
    }
  }

  /**
   * Drop the current stream's connection. load() also drops the "pause" event a
   * pause() may have just queued, so say it is not playing here.
   */
  function disconnect() {
    if (!audio) return;
    destroyHls();
    audio.removeAttribute('src');
    audio.load();
    playback.playing = false;
  }

  // Play whatever the Playback asks for.
  $effect(() => {
    const source = playback.source;
    if (source && audio) untrack(() => void load(source));
  });

  /**
   * Each load gets a number; async work for an older one (tags, cover) is
   * dropped when it finishes after a newer track was started.
   */
  let loadId = 0;

  async function load({ item, autoplay, startAt }: PlaySource) {
    if (!audio) return;
    releaseArt();
    errorMsg = '';
    const id = ++loadId;
    nowPlaying = '';
    paused = false;
    stopped = false;
    starting = autoplay;
    audible = false;
    position = 0;
    duration = 0;
    const live = item.kind === 'stream';
    streamTry = 0;
    destroyHls();
    const isHls = live && isHlsUrl(item.source);
    const src = isHls
      ? `/api/playlist/${item.id}/hls`
      : live
        ? streamSrc(item.id)
        : `/api/playlist/${item.id}/audio`;
    track = {
      title: item.title,
      artist: item.artist,
      album: item.album,
      artUrl: '',
      live,
      hls: isHls,
      src,
    };
    if (live) rgGain = null;
    const gain = live ? null : fetchReplayGain(item.id);
    if (live && !autoplay) {
      // Restored at launch: not connected until Play (togglePlay connects a
      // stopped stream).
      disconnect();
      stopped = true;
    } else if (isHls) {
      void startHls(src, id);
    } else {
      audio.src = src;
      if (!live && startAt > 0) {
        position = startAt;
        // Restored at launch where it was: shown "Paused" there, not "Stopped".
        if (!autoplay) paused = true;
        audio.addEventListener(
          'loadedmetadata',
          () => {
            if (id === loadId && audio) audio.currentTime = startAt;
          },
          { once: true },
        );
      }
      // The new file replaced the old one (which stopped) and loads while its
      // ReplayGain is read.
      if (gain && !(await useReplayGain(gain, id))) return; // another item started
      if (autoplay) startPlaying();
    }
    savedAt = startAt;
    // The Playback's position: set by saveResume when it plays (saved for the
    // next launch too), else here.
    if (autoplay) playback.saveResume(live ? 0 : startAt);
    else playback.position = live ? 0 : startAt;
    // A track's cover, or an online stream's own image (set in the Streams
    // list).
    setArt(id, await fetchImage(`/api/playlist/${item.id}/cover`));
  }

  /**
   * A track's ReplayGain: waited for when on, so the track starts at the right
   * level; else taken aside, ready if it is turned on mid-track. False when
   * another item was started meanwhile.
   */
  async function useReplayGain(gain: Promise<ReplayGain | null>, id: number): Promise<boolean> {
    if (rgSettings.mode === 'off') {
      rgGain = null;
      void gain.then((got) => {
        if (id === loadId) rgGain = got;
      });
      return true;
    }
    const got = await gain;
    if (id !== loadId || !audio) return false;
    rgGain = got;
    return true;
  }

  function startPlaying() {
    audio?.play().catch(() => {
      /* reported by the element's error event */
    });
  }

  /**
   * Show `artUrl` as the current track's cover - unless another track was
   * started meanwhile.
   */
  function setArt(id: number, artUrl: string) {
    if (id !== loadId || !track) {
      if (artUrl) URL.revokeObjectURL(artUrl);
      return;
    }
    if (track.artUrl) URL.revokeObjectURL(track.artUrl);
    track.artUrl = artUrl;
  }

  /**
   * The art of what is playing changed (a stream's image was set or removed):
   * fetch it again.
   */
  let seenArtVersion = 0;
  $effect(() => {
    const version = playback.artVersion;
    if (version === seenArtVersion) return;
    seenArtVersion = version;
    const itemId = untrack(() => playback.source?.item.id);
    if (itemId == null) return;
    const id = loadId;
    void fetchImage(`/api/playlist/${itemId}/cover`).then((url) => setArt(id, url));
  });

  /**
   * An object URL of the image at `url`, or '' if there is none.
   */
  async function fetchImage(url: string): Promise<string> {
    try {
      const res = await fetch(url);
      return res.ok ? URL.createObjectURL(await res.blob()) : '';
    } catch {
      return '';
    }
  }

  // --- An online stream's address: the n-th one behind its URL (see
  //     /api/playlist/<id>/stream)
  /**
   * Which of the stream's addresses is being played (0 = the first listed).
   */
  let streamTry = 0;
  /**
   * Addresses to try before telling the stream can't be played.
   */
  const MAX_STREAM_TRIES = 4;
  const streamSrc = (itemId: number) => `/api/playlist/${itemId}/stream?try=${streamTry}`;
  /**
   * Said once none of a stream's addresses plays (or hls.js gives up on it).
   */
  const streamUnplayable = $derived(
    context.t(
      'This stream cannot be played (offline, or a wrong address?).',
      'Ce flux ne peut pas être lu (hors ligne, ou adresse erronée ?).',
      'Dieser Stream kann nicht abgespielt werden (offline oder falsche Adresse?).',
      'Esta emisora no se puede reproducir (¿está fuera de línea o la dirección es incorrecta?).',
      'このストリームは再生できません（オフラインか、アドレスが間違っている可能性があります）。',
    ),
  );

  function onError() {
    if (!audio || !track || !audio.getAttribute('src')) return; // stopped stream: not an error
    if (track.hls) {
      streamFailed();
      return;
    }
    const itemId = playback.source?.item.id;
    if (track.live && itemId != null && streamTry < MAX_STREAM_TRIES - 1) {
      // This address failed (down, or dropped): try the next one the radio
      // lists.
      streamTry++;
      track.src = streamSrc(itemId);
      audio.src = track.src;
      startPlaying();
      return;
    }
    errorMsg = track.live
      ? streamUnplayable
      : context.t(
          'This file cannot be played.',
          'Ce fichier ne peut pas être lu.',
          'Diese Datei kann nicht abgespielt werden.',
          'Este archivo no se puede reproducir.',
          'このファイルは再生できません。',
        );
    starting = false;
  }

  /**
   * hls.js gave up on the HLS stream (it can't be reached, or it dropped): say
   * so, and leave it stopped (Play tries again).
   */
  function streamFailed() {
    disconnect();
    stopped = true;
    position = 0;
    starting = false;
    errorMsg = streamUnplayable;
  }

  /**
   * --- The UFO easter egg (Ufo.svelte, the window event "tweakable:ufo"): it
   *     comes each time a song by The Shaggs (or The Spaggs) starts playing -
   *     once per start of a track (again after Stop or its end, not after a
   *     pause), and for a stream whenever the title it announces names them
   */
  let ufoLoad = 0;
  let ufoTitle = '';
  const callUfo = () => window.dispatchEvent(new CustomEvent('tweakable:ufo'));

  function ufoOnPlaying() {
    const item = playback.source?.item;
    if (!item || ufoLoad === loadId) return;
    ufoLoad = loadId;
    if (isShaggs(item.artist, item.title, item.album, item.kind === 'track' ? item.source : ''))
      callUfo();
  }
  $effect(() => {
    const title = nowPlaying;
    if (title === ufoTitle) return;
    ufoTitle = title;
    if (isShaggs(title)) callUfo();
  });

  /**
   * --- An online stream: what it is playing now, asked every 15 s while it
   *     plays
   */
  const NOW_PLAYING_EVERY_MS = 15000;
  $effect(() => {
    const itemId = playback.source?.item.id;
    if (!track?.live || track.hls || !playback.playing || itemId == null) return;
    const id = loadId;
    let active = true;
    const poll = async () => {
      try {
        const res = await fetch(`/api/playlist/${itemId}/now-playing?try=${streamTry}`);
        const title = res.ok ? ((await res.json()).title as string | null) : null;
        // Keep the last title known if a lookup fails; drop answers for an
        // older track.
        if (active && id === loadId && title) nowPlaying = title;
      } catch {
        /* backend unreachable: try again next time */
      }
    };
    void poll();
    const timer = setInterval(poll, NOW_PLAYING_EVERY_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  });

  /**
   * --- Recording the online stream being played (playerRecording.svelte.ts)
   */
  const rec = new PlayerRecording(context, () => playback.currentId);

  // The global media shortcuts (electron/audio-player.cjs, Settings >
  // Shortcuts) do what the buttons do, even while another app has the focus.
  // A press comes with the shortcut's id, the action's name. Play/Pause with
  // nothing loaded starts the playlist.
  onMount(() =>
    window.tweakable?.shortcuts?.onPressed?.((action: string) => {
      if (action === 'playPause') {
        if (track) togglePlay();
        else if (playback.items.length) playback.play(playback.items[0]);
      } else if (action === 'stop') stop();
      else if (action === 'previous') previous();
      else if (action === 'next') playback.next();
    }),
  );

  /**
   * --- Files / folders (or a stream) dropped on the panel replace the
   *     playlist, and it plays
   */
  const zone = new FileDropZone(
    (files) => void replaceWith(files),
    (streamId) => void replaceWithStream(streamId),
  );

  async function replaceWithStream(streamId: number) {
    try {
      await playback.playStream(streamId);
    } catch {
      errorMsg = context.t(
        'The stream could not be played.',
        "Le flux n'a pas pu être lu.",
        'Der Stream konnte nicht abgespielt werden.',
        'No se pudo reproducir la emisora.',
        'ストリームを再生できませんでした。',
      );
    }
  }

  async function replaceWith(files: File[]) {
    const paths = pathsOf(files);
    if (!paths.length) return;
    try {
      const added = await playback.replace(paths);
      if (!added) {
        errorMsg = context.t(
          'No audio files in what was dropped.',
          'Aucun fichier audio dans ce qui a été déposé.',
          'Unter den abgelegten Dateien sind keine Audiodateien.',
          'No hay archivos de audio en lo que se soltó.',
          'ドロップされたものにオーディオファイルがありません。',
        );
      }
    } catch {
      errorMsg = context.t(
        'The files could not be played.',
        "Les fichiers n'ont pas pu être lus.",
        'Die Dateien konnten nicht abgespielt werden.',
        'No se pudieron reproducir los archivos.',
        'ファイルを再生できませんでした。',
      );
    }
  }

  // --- Remembering what is playing and where, for the next launch ---
  /**
   * The position last saved (seconds; always 0 for an online stream).
   */
  let savedAt = 0;

  /**
   * Save the position if it moved 5 s or more since the last save, or anyway
   * when `force`.
   */
  function rememberPosition(force = false) {
    if (!audio || !track) return;
    const p = track.live ? 0 : audio.currentTime;
    if (!force && Math.abs(p - savedAt) < 5) return;
    savedAt = p;
    playback.saveResume(p);
  }

  /**
   * --- The <audio> element's events ---
   */
  function onEnded() {
    playback.playing = false;
    // The end of the playlist: the next launch starts this track over, and the
    // playlist counts as heard to its end (a recent copy of it plays again
    // from the start).
    if (!playback.next()) {
      savedAt = 0;
      playback.saveResume(0, true);
    }
  }

  function onDurationChange() {
    // A live stream's duration is Infinity: shown as "∞", and 0 here (nothing
    // to seek in).
    const d = audio?.duration ?? 0;
    duration = Number.isFinite(d) ? d : 0;
    // Teach the playlist a track's real duration (its tags may have had none,
    // or a rough one).
    const source = playback.source;
    if (!source || source.item.kind !== 'track' || duration <= 0) return;
    const known = playback.items.find((it) => it.id === source.item.id)?.duration;
    if (known == null || Math.abs(known - duration) >= 1) {
      playback.setDuration(source.item.id, duration);
    }
  }

  /**
   * --- Controls ---
   */
  function togglePlay() {
    if (!audio || !track) return;
    if (audio.paused) {
      // A stopped stream is disconnected (see stop): connect again.
      if (!connected()) {
        errorMsg = '';
        stopped = false;
        position = 0;
        connectAndPlay();
      } else audio.play().catch(() => {});
    } else {
      audio.pause();
      paused = true;
    }
  }

  function stop() {
    if (!audio) return;
    ufoLoad = 0; // played again, it calls the UFO again
    if (rec.recordingThis) void rec.recording.stop();
    audio.pause();
    paused = false;
    if (track?.live) {
      // Drop the connection (a paused live stream would keep downloading).
      disconnect();
      stopped = true;
      position = 0;
    } else {
      audio.currentTime = 0;
      rememberPosition(true);
    }
  }

  function previous() {
    if (!audio) return;
    if (track?.live) {
      playback.previous();
      return;
    }
    // Past the first seconds, or with nothing before: back to the start of this
    // track.
    if (audio.currentTime > 3 || !playback.previous()) audio.currentTime = 0;
  }

  function seek(e: Event) {
    if (audio) audio.currentTime = Number((e.currentTarget as HTMLInputElement).value);
  }

  const fill = $derived(duration > 0 ? (position / duration) * 100 : 0);

  /**
   * The title shown (a stream's "Artist - Title" while it announces one), and
   * its tooltip: closed when the title changes, so it never shows an old one.
   */
  const shownTitle = $derived.by(() => (track ? nowPlaying || track.title : ''));
  const tips = new HoverTip();
  $effect(() => {
    void shownTitle;
    untrack(tips.close);
  });

  /**
   * What PlayState shows on the right of the title.
   */
  const playState: PlayStateKind = $derived(
    playback.playing && audible
      ? 'playing'
      : paused
        ? 'paused'
        : (starting || playback.playing) && !errorMsg
          ? 'loading'
          : 'stopped',
  );
</script>

<div
  class="player ui-drop-zone"
  class:dragging={zone.active}
  class:no-art={!track?.artUrl}
  role="region"
  aria-label={context.t('Player', 'Lecteur', 'Player', 'Reproductor', 'プレーヤー')}
  {...zone.handlers}
>
  <audio
    bind:this={audio}
    onplay={() => {
      playback.playing = true;
      paused = false;
      starting = false;
    }}
    onplaying={() => {
      audible = true;
      ufoOnPlaying();
      if (track?.hls && Number.isNaN(hlsTimeBase)) hlsTimeBase = audio?.currentTime ?? 0;
    }}
    onwaiting={() => (audible = false)}
    onemptied={() => (audible = false)}
    onpause={() => {
      playback.playing = false;
      audible = false;
      rememberPosition(true);
    }}
    onended={() => {
      audible = false;
      ufoLoad = 0;
      onEnded();
    }}
    ontimeupdate={() => {
      const t = audio?.currentTime ?? 0;
      position = track?.hls ? (Number.isNaN(hlsTimeBase) ? 0 : Math.max(0, t - hlsTimeBase)) : t;
      if (track && !track.live) playback.position = t;
      if (playback.playing) rememberPosition();
    }}
    ondurationchange={onDurationChange}
    onerror={onError}
  ></audio>

  {#if track?.artUrl}
    <button class="art zoomable" type="button" onclick={() => (coverOpen = true)}>
      <img
        src={track.artUrl}
        alt={context.t('Album art', 'Pochette', 'Albumcover', 'Carátula', 'アルバムアート')}
      />
    </button>
  {/if}

  <div class="main">
    <div class="head">
      <div class="info">
        {#if track}
          <div class="title" {@attach tips.on(() => shownTitle)}>{shownTitle}</div>
          <div class="sub">
            {#if errorMsg}
              <span class="error">{errorMsg}</span>
            {:else if rec.note}
              <span class:error={rec.note.error}>{rec.note.text}</span>
            {:else}
              {track.live
                ? nowPlaying
                  ? track.title
                  : context.t(
                      'Online stream',
                      'Flux en ligne',
                      'Online-Stream',
                      'Emisora en línea',
                      'オンラインストリーム',
                    )
                : [track.artist, track.album].filter(Boolean).join(' - ')}
            {/if}
          </div>
        {:else}
          <div class="title">
            {context.t('No track', 'Aucune piste', 'Kein Titel', 'Ninguna pista', '曲なし')}
          </div>
          <div class="sub">
            {#if errorMsg}
              <span class="error">{errorMsg}</span>
            {:else}
              {context.t(
                'Double-click a playlist item, or drop audio files or a stream here to play them.',
                'Double-cliquez sur un élément de la liste, ou déposez des fichiers audio ou un flux ici pour les lire.',
                'Doppelklicke auf ein Element der Wiedergabeliste oder lege Audiodateien oder einen Stream hier ab, um sie abzuspielen.',
                'Haz doble clic en un elemento de la lista o suelta aquí archivos de audio o una emisora para reproducirlos.',
                '再生するには、プレイリストの項目をダブルクリックするか、オーディオファイルまたはストリームをここにドロップしてください。',
              )}
            {/if}
          </div>
        {/if}
      </div>
      {#if rec.recordingThis && rec.recording.status.startedAt != null}
        <span class="rec-badge">
          <span class="rec-dot"></span>
          REC {time((rec.now - rec.recording.status.startedAt) / 1000)}
        </span>
      {/if}
      {#if track}
        <PlayState state={playState} />
      {/if}
    </div>

    <div class="progress">
      <span class="time">{time(position)}</span>
      <input
        class="ui-range"
        class:audible
        class:streaming={track?.live && playback.playing && audible}
        type="range"
        min="0"
        max={duration || 0}
        step="any"
        value={position}
        oninput={seek}
        onchange={() => rememberPosition(true)}
        disabled={!track || !duration || track.live}
        style="--fill:{fill}%"
        aria-label={context.t(
          'Position in the track',
          'Position dans la piste',
          'Position im Titel',
          'Posición en la pista',
          '再生位置',
        )}
      />
      <span class="time">{track?.live ? '∞' : time(duration)}</span>
    </div>

    <div class="controls">
      <div class="transport">
        <button
          class="ui-ctl"
          type="button"
          aria-label={context.t('Previous', 'Précédent', 'Vorheriger Titel', 'Anterior', '前へ')}
          disabled={!track}
          onclick={previous}
        >
          <Icon name="previous" />
        </button>
        <button
          class="ui-ctl play"
          type="button"
          aria-label={playback.playing
            ? context.t('Pause', 'Pause', 'Pausieren', 'Pausar', '一時停止')
            : context.t('Play', 'Lecture', 'Abspielen', 'Reproducir', '再生')}
          disabled={!track}
          onclick={togglePlay}
        >
          <Icon name={playback.playing ? 'pause' : 'play'} size={24} />
        </button>
        <button
          class="ui-ctl"
          type="button"
          aria-label={context.t('Stop', 'Arrêt', 'Stoppen', 'Detener', '停止')}
          disabled={!track}
          onclick={stop}
        >
          <Icon name="stop" />
        </button>
        <button
          class="ui-ctl"
          type="button"
          aria-label={context.t('Next', 'Suivant', 'Nächster Titel', 'Siguiente', '次へ')}
          disabled={!playback.hasNext}
          onclick={() => playback.next()}
        >
          <Icon name="next" />
        </button>
        {#if track?.live && !track.hls && !stopped}
          <button
            class="ui-ctl rec"
            class:on={rec.recordingThis}
            type="button"
            aria-label={rec.title}
            aria-pressed={rec.recordingThis}
            disabled={rec.recording.busy}
            onclick={() => rec.toggle(!!track?.live, streamTry, nowPlaying)}
          >
            <span class="rec-dot"></span>
          </button>
        {/if}
      </div>

      <VolumeControl bind:volume bind:muted />
    </div>
  </div>

  {#if tips.current}
    {@const tip = tips.current}
    {#key tip}
      <Tooltip text={tip.text} anchor={tip.anchor} onclose={tips.close} />
    {/key}
  {/if}

  {#if coverOpen && track?.artUrl}
    <CoverViewer
      src={track.artUrl}
      label={[track.title, track.artist].filter(Boolean).join(' - ')}
      onclose={() => (coverOpen = false)}
    />
  {/if}

  {#if rec.recordingThis && rec.recording.status.askAt != null && rec.recording.status.startedAt != null && rec.recording.status.stopsAt != null && rec.now >= rec.recording.status.askAt}
    <ContinueRecordingDialog
      startedAt={rec.recording.status.startedAt}
      stopsAt={rec.recording.status.stopsAt}
      now={rec.now}
      oncontinue={() => void rec.recording.continue()}
      onstop={() => void rec.recording.stop()}
    />
  {/if}

  {#if zone.active}
    <div class="ui-drop-hint" aria-hidden="true">
      {context.t(
        'Drop to play (replaces the playlist)',
        'Déposez pour lire (remplace la liste)',
        'Ablegen, um abzuspielen (ersetzt die Wiedergabeliste)',
        'Suelta para reproducir (reemplaza la lista de reproducción)',
        'ドロップして再生（プレイリストを置き換え）',
      )}
    </div>
  {/if}
</div>

<style>
  .player {
    box-sizing: border-box;
    height: 100%;
    display: flex;
    gap: 16px;
    /*
     * Tight around the cover (top / bottom / left); the right keeps room after
     * the volume.
     */
    padding: 6px 16px 6px 6px;
  }
  /* Without album art, there is no art section: the same room on both sides. */
  .player.no-art {
    padding-left: 16px;
  }

  /* A square that fills the player's height. */
  .art {
    flex: none;
    height: 100%;
    aspect-ratio: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border-radius: var(--radius);
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--muted);
  }
  /* With a cover, the art is a button that opens it maximized. */
  .art.zoomable {
    padding: 0;
    font: inherit;
    cursor: zoom-in;
  }
  .art.zoomable:hover {
    border-color: var(--accent);
  }
  .art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 10px;
  }
  /* The title lines, with the REC badge on their right while recording. */
  .head {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }
  .info {
    flex: 1;
    min-width: 0;
  }
  .rec-badge {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 10px;
    border-radius: 999px;
    background: var(--record);
    color: #fff;
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    font-variant-numeric: tabular-nums;
  }
  .rec-badge .rec-dot {
    width: 8px;
    height: 8px;
    background: #fff;
  }

  .title,
  .sub {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title {
    font-size: 1.15rem;
    font-weight: 600;
    color: var(--name-text);
  }
  .sub {
    min-height: 1.2em;
    font-size: 0.85rem;
    color: var(--muted);
  }
  .error {
    color: var(--danger);
  }

  .progress {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  /*
   * The progress bar's fill: the plain gray when stopped / paused / still
   * connecting, a bit more contrasted while sound is really coming out
   * (audible).
   */
  .progress .ui-range {
    flex: 1;
  }
  .progress .ui-range.audible {
    --range-fill: color-mix(in srgb, var(--range-fill-base) 80%, var(--name-text));
  }
  /*
   * An online stream playing: no position to show, so faint diagonal stripes
   * across the whole track instead - the fill color blended well into the
   * track's, so they stay discreet (kept at full opacity, although the bar is
   * disabled).
   */
  .progress .ui-range.streaming {
    opacity: 1;
  }
  .progress .ui-range.streaming::-webkit-slider-runnable-track {
    background: repeating-linear-gradient(
      -45deg,
      color-mix(in srgb, var(--range-fill-base) 40%, var(--range-track)) 0 5px,
      var(--range-track) 5px 10px
    );
  }
  .time {
    flex: none;
    min-width: 36px;
    font-size: 0.75rem;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .time:last-child {
    text-align: right;
  }

  .controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .transport {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  /*
   * The big round play button: the main action's colors (ui.css --primary-*).
   */
  .ui-ctl.play {
    width: 42px;
    height: 42px;
    background: var(--primary-bg);
    color: var(--primary-text);
  }
  .ui-ctl.play:hover:not(:disabled) {
    background: var(--primary-hover);
  }

  /*
   * The record button: a red dot; while recording, solid red with a white dot
   * and a soft halo.
   */
  .rec-dot {
    display: block;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--record);
  }
  .ui-ctl.rec {
    margin-left: 6px;
  }
  .ui-ctl.rec:hover:not(:disabled) {
    background: color-mix(in srgb, var(--record) 18%, transparent);
  }
  .ui-ctl.rec.on,
  .ui-ctl.rec.on:hover:not(:disabled) {
    background: var(--record);
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--record) 25%, transparent);
    animation: rec-halo 2s ease-in-out infinite;
  }
  .ui-ctl.rec.on .rec-dot {
    background: #fff;
  }
  @keyframes rec-halo {
    50% {
      box-shadow: 0 0 0 7px color-mix(in srgb, var(--record) 12%, transparent);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .ui-ctl.rec.on {
      animation: none;
    }
  }
</style>
