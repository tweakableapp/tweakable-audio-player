<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // The malleable app's root page: an audio player. Three sections:
  //   - LEFT (resizable): the online streams, by name (StreamsList).
  //   - TOP RIGHT: the playlist - tracks and streams (Playlist). It zooms by
  //     itself: Ctrl/Cmd + wheel over it (the rest of the window keeps its
  //     zoom), or its header's - / % / + control (ZoomControl, like the
  //     titlebar's; shown when Settings > Appearance > "Show zoom control" is
  //     on - nothing is shown otherwise). Its bar's clock button opens the
  //     recent playlists (RecentPlaylists), to continue one where it was
  //     left; RecentNotice, under the bar, offers to continue a list dropped
  //     again.
  //   - BOTTOM RIGHT (resizable): the player - album art, current track,
  //     progress bar, playing controls and volume (Player).
  // The panel sizes and the playlist's zoom + column sizes persist across
  // launches in the app's OWN database (via /api/settings/layout), loaded on
  // the server (+page.server.ts), so the first render already has them. So do
  // the streams and the playlist, which the Playlist and the Player share
  // through one Playback (playback.svelte.ts).
  //============================================================================

  import { onMount } from 'svelte';
  import { getAppContext } from '$lib/common/context.svelte';
  import ZoomControl from '$lib/client/ZoomControl.svelte';
  import { appearancePrefs, followAppearancePrefs } from '$lib/client/appearancePrefs.svelte';
  import StreamsList from '$lib/client/StreamsList.svelte';
  import Playlist from '$lib/client/Playlist.svelte';
  import { clampColumn } from '$lib/client/playlistColumns';
  import Player from '$lib/client/Player.svelte';
  import { Playback } from '$lib/client/playback.svelte';
  import Icon from '$lib/client/Icon.svelte';
  import RecentPlaylists from '$lib/client/RecentPlaylists.svelte';
  import RecentNotice from '$lib/client/RecentNotice.svelte';

  import type { PageProps } from './$types';

  /**
   * Server-loaded data (+page.server.ts): the saved layout (or null on first
   * run), the playlist, the streams, what was playing at the last quit (shown
   * again in the player, paused) and the player's volume.
   */
  const { data }: PageProps = $props();

  /**
   * The app's Context: the `context.t(en, fr, de, es, ja)` i18n pattern. Every
   * label goes through it, and its language is the app's OWN setting, switched
   * live from the app's Settings > Language.
   */
  const context = getAppContext();
  const lang = () => context.getCurrentLang();

  // svelte-ignore state_referenced_locally
  const playback = new Playback(data?.playlist ?? [], lang, data?.resume ?? null);

  // Tell the Assistant what is in the player (the core adds it to each request
  // the user sends), so "this song" or "this stream" is understood. What is
  // playing, by its playlist place and id - never the file's path.
  $effect(() => {
    const item = playback.source?.item;
    const i = item ? playback.items.findIndex((it) => it.id === item.id) : -1;
    const what = !item
      ? 'Nothing is loaded in the Player'
      : `The Player has ${
          item.kind === 'stream'
            ? `the online stream ${JSON.stringify(item.title)} (Streams list entry ${item.streamId})`
            : `the track ${JSON.stringify(item.title)}${item.artist ? ` by ${JSON.stringify(item.artist)}` : ''}`
        } (${i >= 0 ? `playlist item ${i + 1}` : 'removed from the playlist'}, id ${item.id}), ${
          playback.playing ? 'playing' : 'paused'
        }`;
    window.tweakable?.assistant?.setContext?.(
      `${what}. The playlist has ${playback.items.length} item(s).`,
    );
  });

  /**
   * The Streams list, so the "+" in its header can open its add menu.
   */
  let streamsList: ReturnType<typeof StreamsList> | undefined = $state();
  let playlist: ReturnType<typeof Playlist> | undefined = $state();
  /**
   * The Playlist bar's "Recent" menu, while open: under its button (x = the
   * button's right edge).
   */
  let recentMenu: { x: number; y: number } | null = $state(null);
  let recentButton: HTMLElement | undefined = $state();

  function toggleRecent(button: HTMLElement) {
    if (recentMenu) {
      recentMenu = null;
      return;
    }
    const r = button.getBoundingClientRect();
    recentMenu = { x: r.right, y: r.bottom + 4 };
  }
  /**
   * The Playlist bar's "open files" button (Settings > Appearance; on by
   * default): seeded from the server load, then kept in step live by the
   * settings' tweakable:open-files-button-changed event.
   */
  // svelte-ignore state_referenced_locally
  let openFilesButton = $state(data?.openFilesButton ?? true);
  $effect(() => {
    const onChange = (e: Event) => (openFilesButton = (e as CustomEvent<boolean>).detail);
    window.addEventListener('tweakable:open-files-button-changed', onChange);
    return () => window.removeEventListener('tweakable:open-files-button-changed', onChange);
  });

  const LIMITS: Record<string, [number, number]> = {
    leftW: [160, 640],
    playerH: [120, 480],
    playlistZoom: [0.5, 3],
  };
  const clamp = (v: number, [min, max]: [number, number]) => Math.min(max, Math.max(min, v));

  /**
   * Seed the sizes from the server-loaded saved layout (clamped, so a stale
   * value can't break the layout), falling back to defaults on first run.
   * Seeding here - not in onMount - means the very first render already has the
   * right sizes (no flash).
   */
  // svelte-ignore state_referenced_locally
  const savedLayout = data?.layout ?? null;
  let leftW = $state(clamp(savedLayout?.leftW ?? 260, LIMITS.leftW));
  let playerH = $state(clamp(savedLayout?.playerH ?? 170, LIMITS.playerH));
  let playlistZoom = $state(clamp(savedLayout?.playlistZoom ?? 1, LIMITS.playlistZoom));
  /**
   * The Playlist's column sizes (its header's handles).
   */
  let titleShare = $state(clampColumn(savedLayout?.titleShare, 'titleShare'));
  let timeW = $state(clampColumn(savedLayout?.timeW, 'timeW'));
  /**
   * The pointer is over the Playlist bar: the Playlist shows its column
   * handles. Not over its buttons (Recent playlists, Open files) nor
   * RECENT_BUTTON_MARGIN px left of them: a pointer on its way to a button
   * would open the strip for nothing.
   */
  let playlistBarHover = $state(false);
  let playlistBarEl: HTMLElement | undefined = $state();
  /**
   * How far left of the Recent playlists button the bar stops opening the
   * column strip, in CSS px.
   */
  const RECENT_BUTTON_MARGIN = 32;
  $effect(() => {
    const el = playlistBarEl;
    if (!el) return;
    const move = (e: PointerEvent) => {
      const left = recentButton?.getBoundingClientRect().left;
      playlistBarHover = left == null || e.clientX < left - RECENT_BUTTON_MARGIN;
    };
    const leave = () => (playlistBarHover = false);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
    };
  });

  // Whether zoom controls are shown (Settings > Appearance, kept by the main
  // process), followed live.
  followAppearancePrefs();

  // Audio files opened WITH this app (file manager "Open with" / default app):
  // they REPLACE the playlist and the first one plays (like a drop on the
  // Player). Batches run one after another.
  onMount(() => {
    let chain: Promise<unknown> = Promise.resolve();
    return window.tweakable?.onOpenFiles?.((paths: string[]) => {
      chain = chain
        .then(() => playback.replace(paths))
        .catch((err) => console.error('[app] opening files failed:', err));
    });
  });

  /**
   * Zoom the playlist in (+1) or out (-1) by 10%, within its limits.
   */
  function zoomPlaylist(direction: 1 | -1) {
    playlistZoom = clamp(Math.round(playlistZoom * 10 + direction) / 10, LIMITS.playlistZoom);
  }

  /**
   * Debounced persist to the app's backend whenever a size changes. The FIRST
   * run is skipped so seeding the initial (already-saved) values doesn't write
   * them straight back.
   */
  let persistTimer: ReturnType<typeof setTimeout> | undefined;
  let firstPersist = true;
  $effect(() => {
    // Read the tracked values so the effect re-runs when any of them changes.
    const snapshot = { leftW, playerH, playlistZoom, titleShare, timeW };
    if (firstPersist) {
      firstPersist = false;
      return;
    }
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      void fetch(`/api/settings/layout?lang=${lang()}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(snapshot),
      }).catch(() => {
        /* backend unreachable - the next change retries */
      });
    }, 400);
  });

  /**
   * The panels being resized, bound so a drag can anchor on their ACTUAL
   * rendered size.
   */
  let leftEl: HTMLElement | undefined;
  let playerEl: HTMLElement | undefined;

  /**
   * One pointer-drag resizer for both splitters. axis 'x' drives leftW (the
   * splitter is on the panel's right edge: dragging right grows it); axis 'y'
   * drives playerH (the splitter is on the player's TOP edge: dragging up grows
   * it). startVal is measured from the element's real box
   * (getBoundingClientRect), NOT the state variable, so the drag starts exactly
   * where the divider is. (.left / .pane-player are box-sizing: border-box, so
   * the measured size equals the `width/height: Npx` we set.)
   */
  function makeResizer(
    axis: 'x' | 'y',
    getEl: () => HTMLElement | undefined,
    set: (v: number) => void,
  ) {
    const sign = axis === 'x' ? 1 : -1;
    return (e: PointerEvent) => {
      e.preventDefault();
      const el = e.currentTarget as HTMLElement;
      const start = axis === 'x' ? e.clientX : e.clientY;
      const rect = getEl()?.getBoundingClientRect();
      const startVal = rect ? (axis === 'x' ? rect.width : rect.height) : 0;
      const range = axis === 'x' ? LIMITS.leftW : LIMITS.playerH;
      el.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) =>
        set(clamp(startVal + sign * ((axis === 'x' ? ev.clientX : ev.clientY) - start), range));
      const up = () => {
        el.releasePointerCapture(e.pointerId);
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
    };
  }
  const onResizeX = makeResizer(
    'x',
    () => leftEl,
    (v) => (leftW = v),
  );
  const onResizeY = makeResizer(
    'y',
    () => playerEl,
    (v) => (playerH = v),
  );
</script>

<!-- Refuse a file dropped anywhere but on the player or the playlist: by
     default Electron would replace the app with the dropped file. Those two
     accept drops themselves (their handlers run first). -->
<svelte:window
  ondragover={(e) => {
    if (e.defaultPrevented) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
  }}
  ondrop={(e) => e.preventDefault()}
/>

<main class="layout">
  <section class="left" style="width:{leftW}px" bind:this={leftEl}>
    <header class="section-head">
      <h2 class="section-title">
        {context.t('Streams', 'Flux', 'Streams', 'Emisoras', 'ストリーム')}
      </h2>
      <button
        class="head-btn"
        type="button"
        aria-haspopup="menu"
        title={context.t(
          'Add a stream or a separator',
          'Ajouter un flux ou un séparateur',
          'Stream oder Trennlinie hinzufügen',
          'Añadir una emisora o un separador',
          'ストリームまたは区切りを追加',
        )}
        onclick={(e) => streamsList?.openAddMenu(e.currentTarget)}
      >
        <Icon name="add" size={16} />
      </button>
    </header>
    <div class="section-body">
      <StreamsList bind:this={streamsList} initial={data?.streams ?? []} {playback} />
    </div>
    <div
      class="resize-x"
      onpointerdown={onResizeX}
      role="separator"
      aria-orientation="vertical"
      aria-label={context.t(
        'Resize left panel',
        'Redimensionner le panneau de gauche',
        'Größe des linken Bereichs ändern',
        'Cambiar el tamaño del panel izquierdo',
        '左パネルのサイズを変更',
      )}
    ></div>
  </section>

  <section class="right">
    <div class="pane-playlist">
      <header class="section-head" bind:this={playlistBarEl}>
        <h2 class="section-title">
          {context.t(
            'Playlist',
            'Liste de lecture',
            'Wiedergabeliste',
            'Lista de reproducción',
            'プレイリスト',
          )}
        </h2>
        <div class="head-actions">
          {#if appearancePrefs.zoomControl}
            <div class="head-zoom">
              <ZoomControl
                value={playlistZoom}
                min={LIMITS.playlistZoom[0]}
                max={LIMITS.playlistZoom[1]}
                onout={() => zoomPlaylist(-1)}
                onin={() => zoomPlaylist(1)}
                onreset={() => (playlistZoom = 1)}
                what={{
                  en: 'the playlist',
                  fr: 'la liste',
                  de: 'Wiedergabeliste',
                  es: 'la lista',
                  ja: 'プレイリスト',
                }}
              />
            </div>
          {/if}
          <button
            class="head-btn head-recent"
            type="button"
            aria-haspopup="dialog"
            aria-expanded={recentMenu != null}
            title={context.t(
              'Recent playlists: continue one where you left it',
              "Listes récentes : en reprendre une là où vous l'avez laissée",
              'Letzte Wiedergabelisten: eine dort fortsetzen, wo du aufgehört hast',
              'Listas recientes: continúa una donde la dejaste',
              '最近のプレイリスト：中断したところから続ける',
            )}
            aria-label={context.t(
              'Recent playlists',
              'Listes récentes',
              'Letzte Wiedergabelisten',
              'Listas recientes',
              '最近のプレイリスト',
            )}
            bind:this={recentButton}
            onclick={(e) => toggleRecent(e.currentTarget)}
          >
            <Icon name="history" size={15} />
          </button>
          {#if openFilesButton}
            <button
              class="head-open"
              type="button"
              aria-haspopup="menu"
              onclick={(e) => playlist?.openFilesMenu(e.currentTarget)}
            >
              <Icon name="folder" size={15} />
              {context.t(
                'Open files',
                'Ouvrir des fichiers',
                'Dateien öffnen',
                'Abrir archivos',
                'ファイルを開く',
              )}
            </button>
          {/if}
        </div>
      </header>
      <RecentNotice {playback} />
      <div class="section-body flush">
        <Playlist
          bind:this={playlist}
          {playback}
          zoom={playlistZoom}
          onzoom={zoomPlaylist}
          {titleShare}
          {timeW}
          barHover={playlistBarHover}
          columnsOff={recentMenu != null}
          oncolumns={(sizes) => {
            if (sizes.titleShare != null) titleShare = sizes.titleShare;
            if (sizes.timeW != null) timeW = sizes.timeW;
          }}
        />
      </div>
    </div>

    <div class="pane-player" style="height:{playerH}px" bind:this={playerEl}>
      <div
        class="resize-y"
        onpointerdown={onResizeY}
        role="separator"
        aria-orientation="horizontal"
        aria-label={context.t(
          'Resize the player',
          'Redimensionner le lecteur',
          'Größe des Players ändern',
          'Cambiar el tamaño del reproductor',
          'プレーヤーのサイズを変更',
        )}
      ></div>
      <Player {playback} initialVolume={data?.volume} initialReplayGain={data?.replayGain} />
    </div>
  </section>
</main>

{#if recentMenu}
  <RecentPlaylists
    x={recentMenu.x}
    y={recentMenu.y}
    {playback}
    anchor={recentButton}
    onClose={() => (recentMenu = null)}
  />
{/if}

<style>
  /*
   * Fill the app area below the titlebar. The root layout (+layout.svelte) owns
   * the viewport (100dvh, flex column: Titlebar + .app-content); this page
   * renders inside .app-content - a real flex box - so a plain 100% height
   * resolves against it.
   */
  .layout {
    height: 100%;
    flex: 1;
    width: 100%;
    display: flex;
    min-height: 0;
    font-family: system-ui, sans-serif;
    background: var(--pane-bg);
    color: var(--text);
  }

  .left {
    position: relative;
    flex: 0 0 auto;
    display: flex;
    flex-direction: column;
    min-width: 0;
    background: var(--pane-surface);
    padding-right: 8px;
    /*
     * border-box so getBoundingClientRect().width == the `width: Npx` we set
     * (the drag anchors on the measured width - see makeResizer).
     */
    box-sizing: border-box;
  }
  .right {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .pane-playlist {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--pane-bg);
  }
  .pane-player {
    position: relative;
    flex: 0 0 auto;
    min-height: 0;
    padding-top: 8px;
    background: var(--pane-bg);
    /*
     * border-box so getBoundingClientRect().height == the `height: Npx` we set.
     */
    box-sizing: border-box;
  }

  .section-head {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    height: 30px;
    padding: 0 8px 0 12px;
    background: var(--pane-surface);
    border-bottom: 1px solid var(--border);
  }
  .section-title {
    margin: 0;
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* A small square button in a section's header (the Streams' "+"). */
  .head-btn {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: 5px;
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }
  .head-btn:hover {
    background: var(--hover);
    color: var(--text);
  }
  /* The right end of the Playlist bar: its zoom control + "open files" button. */
  .head-actions {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  /*
   * The Playlist bar's "open files" button: labeled, in the main-action color
   * (like the play button), so it is found at a glance.
   */
  .head-open {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 22px;
    padding: 0 9px 0 7px;
    border: none;
    border-radius: 5px;
    background: var(--primary-bg);
    color: var(--primary-text);
    font: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
  }
  .head-open:hover {
    background: var(--primary-hover);
  }
  /*
   * In the dark theme, a quiet gray instead of the main-action fill: the look
   * it has under the Settings window's backdrop (black at 45%), a little
   * lighter on hover.
   */
  @media (prefers-color-scheme: dark) {
    .head-open {
      background: #33353b;
      color: #868787;
    }
    .head-open:hover {
      background: #40424a;
      color: #b4b5b9;
    }
  }
  /* The playlist's zoom control, sized to the 30px header. */
  .head-zoom {
    display: inline-flex;
    --zc-h: 22px;
  }

  .section-body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 8px;
  }
  /* A body whose content scrolls by itself (the Playlist). */
  .section-body.flush {
    overflow: hidden;
    padding: 0;
  }

  /*
   * Splitters: an 8px hit strip with a 2px center line that thickens on
   * hover/drag.
   */
  .resize-x {
    position: absolute;
    top: 0;
    right: 0;
    width: 8px;
    height: 100%;
    cursor: ew-resize;
    z-index: 5;
    touch-action: none;
  }
  .resize-x::before {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 50%;
    transform: translateX(-50%);
    width: 2px;
    background: var(--border-strong);
    transition: background 0.12s ease;
  }
  .resize-x:hover::before,
  .resize-x:active::before {
    width: 3px;
    background: var(--accent);
  }
  .resize-y {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    height: 8px;
    cursor: ns-resize;
    z-index: 5;
    touch-action: none;
    background: var(--pane-bg);
  }
  .resize-y::before {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    transform: translateY(-50%);
    height: 2px;
    background: var(--border-strong);
    transition: background 0.12s ease;
  }
  .resize-y:hover::before,
  .resize-y:active::before {
    height: 3px;
    background: var(--accent);
  }
</style>
