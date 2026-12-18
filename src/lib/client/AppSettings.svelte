<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // AppSettings.svelte - the APP's OWN Settings modal.
  //
  // This is the thing that opens when you click the gear in the app's titlebar.
  // Everything here - the title, the sections, their contents, the styling -
  // lives IN the app, so it is fully malleable: ask the assistant to rename the
  // title, add a domain-specific section, reorder things, or drop a section you
  // don't want. The app owns its whole window + main process, so these sections
  // are plain app code - no core "doors":
  //
  //   - App-only settings read/write the app's own database over HTTP (e.g. the
  //     language in Language, via /api/settings/lang). This is where the
  //     settings you add for your app go.
  //   - Native settings (About / Appearance theme) talk to the app's OWN main
  //     process through the preload bridge (window.tweakable.info / .theme) -
  //     the app's own Electron code (electron/main.cjs), not a core service.
  //
  // The look deliberately mirrors the assistant's own Settings modal so the two
  // feel like one product.
  //============================================================================

  import { onMount } from 'svelte';
  import { getAppContext } from '$lib/common/context.svelte';
  import AssistantMark from './AssistantMark.svelte';
  import { ASK_FOR_FILE_TYPE, openWithSteps } from './openWith';
  import {
    APP_VERSION_SHOWN_EVENT,
    TWEAKABLE_VERSIONS_SHOWN_EVENT,
    ZOOM_CONTROL_EVENT,
  } from './appearancePrefs.svelte';
  import { darkMode, followDarkMode } from './darkMode.svelte';
  import { accelFor, formatAccel, needsModifier } from '$lib/common/shortcutKeys';
  import {
    DEFAULT_REPLAYGAIN,
    REPLAYGAIN_PREAMP_MAX,
    REPLAYGAIN_PREAMP_MIN,
    formatDb,
    sanitizeReplayGainSettings,
    type ReplayGainMode,
    type ReplayGainSettings,
  } from '$lib/common/replayGain';

  const context = getAppContext();

  /**
   * The app's OWN main-process bridge (preload's window.tweakable). Absent
   * during SSR and in a plain browser (vite dev without Electron) - guard every
   * use.
   */
  const tw = () => (typeof window !== 'undefined' ? window.tweakable : undefined);

  /**
   * macOS puts window/close controls on the left, so on Mac the modal's close
   * control becomes a red traffic-light dot in the top-left (mirrors the native
   * window buttons + the Titlebar).
   */
  const isMac = tw()?.platform === 'darwin';

  const SECTIONS = [
    { id: 'appearance', label: () => context.t('Appearance', 'Apparence') },
    { id: 'playback', label: () => context.t('Playback', 'Lecture') },
    { id: 'language', label: () => context.t('Language', 'Langue') },
    { id: 'recording', label: () => context.t('Recording', 'Enregistrement') },
    { id: 'shortcuts', label: () => context.t('Shortcuts', 'Raccourcis') },
    { id: 'open-with', label: () => context.t('Open with', 'Ouvrir avec') },
    { id: 'about', label: () => context.t('About', 'À propos') },
  ];

  let open = $state(false);
  let section = $state('appearance');

  /**
   * Native-surface state (from the app's own main process).
   */
  let info: any = $state(null);
  let theme = $state('system');
  let zoomControl = $state(true);
  let appVersionShown = $state(true);
  let tweakableVersionsShown = $state(false);
  let trayIcon = $state(true);
  let aurora = $state(false);
  let openFilesButton = $state(true);
  let replayGain: ReplayGainSettings = $state({ ...DEFAULT_REPLAYGAIN });
  /**
   * Where recorded streams go (the app's database; '' = none chosen yet).
   */
  let recordingFolder = $state('');
  let recordingFolderError = $state('');
  /**
   * The window's live zoom factor (from the main process). Fed to the modal as
   * --set-zoom so the Mac close dot can hold a constant real size at any zoom,
   * like the native window buttons (see the CSS).
   */
  let zoom = $state(1);
  /**
   * The global media shortcuts (the app's own main process): { keys, defaults,
   * status }.
   */
  let shortcuts: any = $state(null);
  /**
   * The action whose new key is being typed, or null.
   */
  let capturing: string | null = $state(null);
  let shortcutError = $state('');

  const currentLang = $derived(context.getCurrentLang());

  /**
   * Width of the section list, driven by dragging the divider at its right edge
   * (or the arrow keys on it). Loaded from the app's saved layout
   * (/api/settings/layout) when the modal opens, saved there on drag end; null
   * = the default. The drag also keeps the content pane at least PANE_MIN wide.
   */
  const NAV_DEFAULT = 180;
  const NAV_MIN = 120;
  const NAV_MAX = 420;
  const PANE_MIN = 320;
  let navW: number | null = $state(null);
  let bodyEl: HTMLElement | null = $state(null);

  function clampNavW(w: number) {
    const body = bodyEl?.getBoundingClientRect().width ?? Infinity;
    const max = Math.max(NAV_MIN, Math.min(NAV_MAX, body - PANE_MIN));
    return Math.round(Math.max(NAV_MIN, Math.min(max, w)));
  }

  function saveNavW(w: number) {
    navW = clampNavW(w);
    void fetch(`/api/settings/layout?lang=${currentLang}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ settingsNavW: navW }),
    }).catch(() => {
      /* backend unreachable - the next change retries */
    });
  }

  function onResizeNav(e: PointerEvent) {
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    const nav = handle.previousElementSibling as HTMLElement;
    const startX = e.clientX;
    const startW = nav.getBoundingClientRect().width;
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      navW = clampNavW(startW + (ev.clientX - startX));
    };
    const up = () => {
      handle.releasePointerCapture(e.pointerId);
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      if (navW != null) saveNavW(navW);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  }

  function onNavKey(e: KeyboardEvent) {
    const step = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0;
    if (!step) return;
    e.preventDefault();
    saveNavW((navW ?? NAV_DEFAULT) + step);
  }

  async function loadNavW() {
    try {
      const layout = await (await fetch(`/api/settings/layout?lang=${currentLang}`)).json();
      if (Number.isFinite(layout?.settingsNavW)) navW = clampNavW(layout.settingsNavW);
    } catch {
      /* backend unreachable - keep the default width */
    }
  }

  /**
   * Open the modal - on `at` (a section id) when given, e.g. 'recording' from
   * the record button.
   */
  async function openModal(at?: string) {
    open = true;
    void loadNavW();
    if (at && SECTIONS.some((s) => s.id === at)) section = at;
    void fetch('/api/settings/aurora')
      .then((r) => r.json())
      .then((r) => (aurora = r?.on === true))
      .catch(() => {});
    void fetch('/api/settings/open-files-button')
      .then((r) => r.json())
      .then((r) => (openFilesButton = r?.on !== false))
      .catch(() => {});
    void fetch('/api/settings/replaygain')
      .then((r) => r.json())
      .then((r) => (replayGain = sanitizeReplayGainSettings(r)))
      .catch(() => {});
    recordingFolderError = '';
    void fetch('/api/settings/recording-folder')
      .then((r) => r.json())
      .then((r) => (recordingFolder = typeof r?.folder === 'string' ? r.folder : ''))
      .catch(() => {});
    const t = tw();
    if (t) {
      info = await t.info?.();
      theme = (await t.theme?.get()) ?? 'system';
      zoomControl = (await t.win?.getZoomControl?.()) ?? true;
      appVersionShown = (await t.win?.getAppVersionShown?.()) ?? true;
      tweakableVersionsShown = (await t.win?.getTweakableVersionsShown?.()) ?? false;
      trayIcon = (await t.tray?.get?.()) ?? true;
      shortcuts = (await t.shortcuts?.get?.()) ?? null;
    }
  }

  function closeModal() {
    if (capturing) void endCapture();
    open = false;
  }

  /**
   * --- Shortcuts ---
   */
  const SHORTCUT_ACTIONS = [
    { id: 'playPause', label: () => context.t('Play / Pause', 'Lecture / Pause') },
    { id: 'stop', label: () => context.t('Stop', 'Arrêt') },
    { id: 'previous', label: () => context.t('Previous track', 'Piste précédente') },
    { id: 'next', label: () => context.t('Next track', 'Piste suivante') },
  ];
  /**
   * How an accelerator reads on screen ('Ctrl+Alt+Num 0'); "None" when there is
   * no key.
   */
  const showAccel = (accel: string) => formatAccel(accel) || context.t('None', 'Aucun');

  async function startCapture(action: string) {
    shortcutError = '';
    capturing = action;
    // Release the global keys meanwhile, or the combination being typed would
    // never reach us.
    shortcuts = (await tw()?.shortcuts?.suspend?.(true)) ?? shortcuts;
  }

  async function endCapture(action?: string, accel?: string) {
    capturing = null;
    shortcutError = ''; // a refused key's message goes with the capture
    // The key button keeps no focus, so the keyup of a typed Space/Enter cannot
    // click it again.
    (document.activeElement as HTMLElement | null)?.blur?.();
    const s = tw()?.shortcuts;
    if (!s) return;
    shortcuts = action != null ? await s.set(action, accel) : await s.suspend(false);
  }

  /**
   * While capturing, every key press is the new combination (caught before the
   * modal's Escape).
   */
  function onCaptureKey(e: KeyboardEvent) {
    if (!capturing) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const plain = !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey;
    if (plain && e.key === 'Escape') return void endCapture();
    if (plain && (e.key === 'Backspace' || e.key === 'Delete')) {
      return void endCapture(capturing, '');
    }
    const accel = accelFor(e);
    if (!accel) return; // only modifiers so far
    // Plain keys would be taken from every app: ask for a modifier, except
    // F-keys and media keys.
    if (needsModifier(accel)) {
      shortcutError = context.t(
        'Add Ctrl, Alt, Shift or Meta to the key (Escape cancels).',
        'Ajoutez Ctrl, Alt, Maj ou Méta à la touche (Échap annule).',
      );
      return;
    }
    const other = SHORTCUT_ACTIONS.find(
      (a) => a.id !== capturing && shortcuts?.keys?.[a.id] === accel,
    );
    if (other) {
      shortcutError = context.t(
        `${showAccel(accel)} is already used by "${other.label()}".`,
        `${showAccel(accel)} est déjà utilisé par « ${other.label()} ».`,
      );
      return;
    }
    void endCapture(capturing, accel);
  }

  async function setTheme(next: string) {
    theme = next;
    await tw()?.theme?.set(next);
  }

  async function setZoomControl(next: boolean) {
    zoomControl = next;
    await tw()?.win?.setZoomControl?.(next);
    // Every zoom cluster (the titlebar's, the playlist's -
    // appearancePrefs.svelte.ts) listens for this to show/hide live, without a
    // reload.
    window.dispatchEvent(new CustomEvent(ZOOM_CONTROL_EVENT, { detail: next }));
  }

  async function setAppVersionShown(next: boolean) {
    appVersionShown = next;
    await tw()?.win?.setAppVersionShown?.(next);
    // The titlebar (appearancePrefs.svelte.ts) listens for this to show/hide
    // the app's version live.
    window.dispatchEvent(new CustomEvent(APP_VERSION_SHOWN_EVENT, { detail: next }));
  }

  async function setTweakableVersionsShown(next: boolean) {
    tweakableVersionsShown = next;
    await tw()?.win?.setTweakableVersionsShown?.(next);
    // The titlebar (appearancePrefs.svelte.ts) listens for this to show/hide
    // the Tweakable versions live.
    window.dispatchEvent(new CustomEvent(TWEAKABLE_VERSIONS_SHOWN_EVENT, { detail: next }));
  }

  async function setTrayIcon(next: boolean) {
    trayIcon = next;
    // The app's own main process creates/destroys the system tray icon live.
    await tw()?.tray?.set?.(next);
  }

  async function setOpenFilesButton(next: boolean) {
    openFilesButton = next;
    // The home page (+page.svelte) shows/hides the button live; the DB keeps it
    // for next launch.
    window.dispatchEvent(new CustomEvent('tweakable:open-files-button-changed', { detail: next }));
    await fetch('/api/settings/open-files-button', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ on: next }),
    }).catch(() => {
      /* backend unreachable - the button follows, just not remembered */
    });
  }

  async function setAurora(next: boolean) {
    aurora = next;
    // The root layout (+layout.svelte) shows/hides the effect live; the DB
    // keeps it for next launch.
    window.dispatchEvent(new CustomEvent('tweakable:aurora-changed', { detail: next }));
    await fetch('/api/settings/aurora', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ on: next }),
    }).catch(() => {
      /* backend unreachable - the effect is on screen, just not remembered */
    });
  }

  /**
   * Change the ReplayGain settings: the Player follows live (the
   * tweakable:replaygain-changed event), the DB keeps them for next launch.
   * The pre-amp slider tells the Player while dragged and saves once let go.
   */
  async function setReplayGain(change: Partial<ReplayGainSettings>, save = true) {
    replayGain = sanitizeReplayGainSettings({ ...replayGain, ...change });
    window.dispatchEvent(
      new CustomEvent('tweakable:replaygain-changed', { detail: { ...replayGain } }),
    );
    if (!save) return;
    await fetch('/api/settings/replaygain', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(replayGain),
    }).catch(() => {
      /* backend unreachable - the Player follows, just not remembered */
    });
  }

  const REPLAYGAIN_OPTIONS: {
    id: ReplayGainMode;
    label: () => string;
    help: () => string;
  }[] = [
    {
      id: 'off',
      label: () => context.t('Off', 'Désactivé'),
      help: () => context.t('Every file plays as it is.', 'Chaque fichier est lu tel quel.'),
    },
    {
      id: 'track',
      label: () => context.t('Track gain', 'Gain de la piste'),
      help: () =>
        context.t(
          'Every track at the same loudness. Best for shuffled or mixed playlists.',
          'Chaque piste au même volume sonore. Idéal pour les listes mélangées.',
        ),
    },
    {
      id: 'album',
      label: () => context.t('Album gain', "Gain de l'album"),
      help: () =>
        context.t(
          "Every album at the same loudness, its tracks keeping their differences (a quiet intro stays quiet). Best for whole albums. A file with no album gain uses its track's.",
          "Chaque album au même volume sonore, ses pistes gardant leurs écarts (une intro douce reste douce). Idéal pour les albums entiers. Un fichier sans gain d'album prend celui de sa piste.",
        ),
    },
  ];

  async function setRecordingFolder(next: string) {
    recordingFolderError = '';
    try {
      const res = await fetch(`/api/settings/recording-folder?lang=${context.getCurrentLang()}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ folder: next }),
      });
      if (!res.ok) {
        recordingFolderError = (await res.json().catch(() => null))?.message ?? '';
        return;
      }
      recordingFolder = (await res.json()).folder;
      // The record button (playerRecording.svelte.ts) shows where it saves;
      // tell it live.
      window.dispatchEvent(
        new CustomEvent('tweakable:recording-folder-changed', { detail: recordingFolder }),
      );
    } catch {
      recordingFolderError = context.t(
        'The folder could not be saved.',
        "Le dossier n'a pas pu être enregistré.",
      );
    }
  }

  async function chooseRecordingFolder() {
    const picked = await tw()?.pickFolder?.({
      title: context.t('Recording folder', "Dossier d'enregistrement"),
      defaultPath: recordingFolder || undefined,
    });
    if (picked) await setRecordingFolder(picked);
  }

  async function setLang(next: string) {
    // Persist in the app's own database, then update the shared Context live
    // (no reload).
    context.setLang(next);
    await fetch('/api/settings/lang', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lang: next }),
    }).catch(() => {
      /*
       * backend unreachable - the DB just keeps its previous value; UI already
       * switched
       */
    });
  }

  onMount(() => {
    // The aurora switch is only usable in the dark theme.
    followDarkMode();
    // The app's own titlebar gear (Titlebar.svelte) asks us to open.
    const onOpen = (e: Event) => void openModal((e as CustomEvent).detail?.section);
    window.addEventListener('tweakable:open-settings', onOpen);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) closeModal();
    };
    document.addEventListener('keydown', onKey);
    window.addEventListener('keydown', onCaptureKey, true);
    // Track the live window zoom (initial + Ctrl/Cmd+wheel updates) so the Mac
    // close dot stays a constant real size, mirroring Titlebar.svelte.
    const w = tw()?.win;
    if (w) {
      void w.getZoom?.().then((z: any) => (zoom = Number(z) || 1));
      w.onZoom?.((z: any) => (zoom = Number(z) || 1));
    }
    return () => {
      window.removeEventListener('tweakable:open-settings', onOpen);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('keydown', onCaptureKey, true);
      if (capturing) void endCapture();
    };
  });

  const THEME_OPTIONS = [
    { id: 'system', label: () => context.t('System', 'Système') },
    { id: 'light', label: () => context.t('Light', 'Clair') },
    { id: 'dark', label: () => context.t('Dark', 'Sombre') },
  ];
  const dash = (v: any) => (v == null || v === '' ? '-' : v);

  /**
   * Settings > About links to Tweakable's website. It opens in the user's
   * browser (the main process's shell:open-url), never inside the app window.
   * In a plain browser (vite dev without Electron) it stays a normal link.
   */
  const TWEAKABLE_URL = 'https://tweakable.app';

  function openTweakable(e: MouseEvent) {
    const openUrl = tw()?.openUrl;
    if (!openUrl) return;
    e.preventDefault();
    void openUrl(TWEAKABLE_URL);
  }

  /**
   * Settings > Open with: the file types the app declares (its manifest,
   * through the main process) and the OS's own wording for opening any file
   * with it / making it the default (openWith.ts).
   */
  const fileTypes = $derived<string[]>(
    Array.isArray(info?.fileExtensions) ? info.fileExtensions : [],
  );
  const openWithHow = openWithSteps(tw()?.platform);

  /**
   * Pre-fill a request in the Assistant (the user finishes it and presses Send)
   * and get out of its way.
   */
  function askForFileType() {
    closeModal();
    void tw()?.assistant?.summon(context.t(ASK_FOR_FILE_TYPE.en, ASK_FOR_FILE_TYPE.fr));
  }
</script>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="a-set-scrim" style="--set-zoom: {zoom}" onclick={closeModal}>
    <div
      class="a-settings"
      role="dialog"
      tabindex="-1"
      aria-modal="true"
      aria-label={context.t('Settings', 'Paramètres')}
      onclick={(e) => e.stopPropagation()}
    >
      <header class="a-set-top" class:is-mac={isMac}>
        <h2 class="a-set-title">{context.t('Settings', 'Paramètres')}</h2>
        <button
          class="a-set-x"
          type="button"
          aria-label={context.t('Close settings', 'Fermer les paramètres')}
          onclick={closeModal}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" />
          </svg>
        </button>
      </header>

      <div class="a-set-body" bind:this={bodyEl}>
        <nav
          class="a-set-nav"
          style={navW != null ? `flex-basis: ${navW}px` : undefined}
          aria-label={context.t('Settings sections', 'Sections des paramètres')}
        >
          {#each SECTIONS as s (s.id)}
            <button
              class="a-set-nav-item"
              class:active={section === s.id}
              type="button"
              aria-current={section === s.id ? 'true' : undefined}
              onclick={() => (section = s.id)}>{s.label()}</button
            >
          {/each}
        </nav>
        <!-- Drag to resize the section list (double-click resets it; arrow keys
             when focused). The width is remembered in the app's database, with
             the rest of its layout. A focusable separator is an ARIA widget (it
             carries aria-valuenow), which Svelte's a11y check doesn't know. -->
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
        <div
          class="a-set-nav-resize"
          role="separator"
          tabindex="0"
          aria-orientation="vertical"
          aria-valuemin={NAV_MIN}
          aria-valuemax={NAV_MAX}
          aria-valuenow={navW ?? NAV_DEFAULT}
          aria-label={context.t(
            'Resize the section list (double-click to reset)',
            'Redimensionner la liste des sections (double-clic pour réinitialiser)',
          )}
          onpointerdown={onResizeNav}
          ondblclick={() => saveNavW(NAV_DEFAULT)}
          onkeydown={onNavKey}
        ></div>

        <div class="a-set-pane">
          <div class="a-set-col">
            <h1 class="a-set-page-title">{SECTIONS.find((s) => s.id === section)?.label()}</h1>
            <p class="a-set-note">
              {context.t(
                "These are this app's own settings - edit them by asking the Assistant. The Assistant has its own settings, separate from these: click the gear in the Assistant's window. That is where a lot of the magic happens - the AI, how changes are applied, the history of every change, and more.",
                "Ce sont les réglages de cette application - modifiez-les en le demandant à l'Assistant. L'Assistant a ses propres réglages, distincts de ceux-ci : cliquez sur l'engrenage de la fenêtre de l'Assistant. C'est là que se passe une bonne partie de la magie : l'IA, la façon dont les changements sont appliqués, l'historique de chaque changement, et plus encore.",
              )}
            </p>

            {#if section === 'about'}
              <div class="a-field">
                <dl class="a-info">
                  <div>
                    <dt>{context.t('Name', 'Nom')}</dt>
                    <dd>{dash(info?.name)}</dd>
                  </div>
                  <div>
                    <dt>{context.t('Version', 'Version')}</dt>
                    <dd>{dash(info?.version)}</dd>
                  </div>
                  {#if info?.officialVersion}
                    <div>
                      <dt>{context.t('Base app', 'App de base')}</dt>
                      <dd>
                        {info.officialName
                          ? `${info.officialName}, version ${info.officialVersion}`
                          : `Version ${info.officialVersion}`}
                      </dd>
                    </div>
                  {/if}
                  <div>
                    <dt>{context.t('Made with', 'Créée avec')}</dt>
                    <dd>
                      <a class="a-link" href={TWEAKABLE_URL} onclick={openTweakable}
                        >tweakable.app</a
                      >
                    </dd>
                  </div>
                  <div>
                    <dt>{context.t('Target kit', 'Kit cible')}</dt>
                    <dd>{dash(info?.targetKitSlug)}</dd>
                  </div>
                  <div>
                    <dt>
                      {context.t('Compatible core major', 'Version majeure de core compatible')}
                    </dt>
                    <dd>{dash(info?.targetKitMajor)}</dd>
                  </div>
                  <div>
                    <dt>{context.t('Tweakable version', 'Version de Tweakable')}</dt>
                    <dd>{dash(info?.coreVersion)}</dd>
                  </div>
                  <div>
                    <dt>{context.t('Electron', 'Electron')}</dt>
                    <dd>{dash(info?.electron)}</dd>
                  </div>
                  <div>
                    <dt>{context.t('Node', 'Node')}</dt>
                    <dd>{dash(info?.node)}</dd>
                  </div>
                  <div>
                    <dt>{context.t('App folder', "Dossier de l'application")}</dt>
                    <dd class="a-mono">{dash(info?.appDir)}</dd>
                  </div>
                  {#if info?.dataDir && info.dataDir !== info.appDir}
                    <div>
                      <dt>{context.t('Data folder', 'Dossier des données')}</dt>
                      <dd class="a-mono">{info.dataDir}</dd>
                    </div>
                  {/if}
                </dl>
              </div>
            {:else if section === 'appearance'}
              <h2>{context.t('Theme', 'Thème')}</h2>
              <p class="a-help">
                {context.t(
                  'Choose how the app looks. System follows your OS setting.',
                  "Choisissez l'apparence de l'application. Système suit le réglage de votre OS.",
                )}
              </p>
              <div class="a-field">
                {#each THEME_OPTIONS as opt (opt.id)}
                  <label class="a-radio">
                    <input
                      type="radio"
                      name="theme"
                      checked={theme === opt.id}
                      onchange={() => setTheme(opt.id)}
                    />
                    <span>{opt.label()}</span>
                  </label>
                {/each}
              </div>

              <h2>{context.t('Effects', 'Effets')}</h2>
              <div class="a-field">
                <div class="a-toggle-row">
                  <div class="a-toggle-text">
                    <span class="a-toggle-label"
                      >{context.t('Aurora borealis', 'Aurore boréale')}</span
                    >
                    <span class="a-help"
                      >{context.t(
                        'Soft blue, purple and green lights drifting slowly over the whole app. Dark theme only.',
                        "De douces lueurs bleues, violettes et vertes qui dérivent lentement sur toute l'application. Thème sombre seulement.",
                      )}
                      {#if !darkMode.on}
                        {context.t(
                          'Choose the Dark theme above to use it.',
                          'Choisissez le thème Sombre ci-dessus pour l’utiliser.',
                        )}
                      {/if}</span
                    >
                  </div>
                  <!-- In the light theme the switch is greyed out; it keeps
                       its value for the dark theme. -->
                  <label class="switch">
                    <input
                      type="checkbox"
                      checked={aurora}
                      disabled={!darkMode.on}
                      onchange={(e) => setAurora(e.currentTarget.checked)}
                    />
                    <span class="switch-track"></span>
                    {#if !darkMode.on}
                      <!-- On hover: why it cannot be used (the help text says
                           it too, for screen readers). -->
                      <span class="switch-tip" aria-hidden="true"
                        >{context.t(
                          'Only available in dark mode',
                          'Disponible seulement en mode sombre',
                        )}</span
                      >
                    {/if}
                  </label>
                </div>
              </div>

              <h2>{context.t('Title bar', 'Barre de titre')}</h2>
              <div class="a-field">
                <div class="a-toggle-row">
                  <div class="a-toggle-text">
                    <span class="a-toggle-label"
                      >{context.t('Show app version', "Afficher la version de l'application")}</span
                    >
                    <span class="a-help"
                      >{context.t(
                        "Show this app's version next to its name in the title bar. It goes up each time you apply changes.",
                        'Afficher la version de cette application à côté de son nom dans la barre de titre. Elle augmente chaque fois que vous appliquez des changements.',
                      )}</span
                    >
                  </div>
                  <label class="switch">
                    <input
                      type="checkbox"
                      checked={appVersionShown}
                      onchange={(e) => setAppVersionShown(e.currentTarget.checked)}
                    />
                    <span class="switch-track"></span>
                  </label>
                </div>
              </div>
              <div class="a-field">
                <div class="a-toggle-row">
                  <div class="a-toggle-text">
                    <span class="a-toggle-label"
                      >{context.t(
                        'Show Tweakable versions',
                        'Afficher les versions Tweakable',
                      )}</span
                    >
                    <span class="a-help"
                      >{context.t(
                        'Also show the Tweakable version and the version of the base app this app comes from (its full name is in About).',
                        "Afficher aussi la version de Tweakable et celle de l'app de base dont vient cette application (son nom complet est dans À propos).",
                      )}</span
                    >
                  </div>
                  <label class="switch">
                    <input
                      type="checkbox"
                      checked={tweakableVersionsShown}
                      onchange={(e) => setTweakableVersionsShown(e.currentTarget.checked)}
                    />
                    <span class="switch-track"></span>
                  </label>
                </div>
              </div>

              <h2>{context.t('Zoom', 'Zoom')}</h2>
              <div class="a-field">
                <div class="a-toggle-row">
                  <div class="a-toggle-text">
                    <span class="a-toggle-label"
                      >{context.t('Show zoom control', 'Afficher le contrôle de zoom')}</span
                    >
                    <span class="a-help"
                      >{context.t(
                        'Show the zoom buttons (- / % / +) in the title bar, and in the playlist header for the playlist alone. When hidden, you can still zoom with Ctrl/Cmd + mouse wheel (over the playlist: the playlist alone).',
                        "Afficher les boutons de zoom (- / % / +) dans la barre de titre, et dans l'en-tête de la liste de lecture pour la liste seule. Une fois masqués, vous pouvez toujours zoomer avec Ctrl/Cmd + molette (sur la liste : la liste seule).",
                      )}</span
                    >
                  </div>
                  <label class="switch">
                    <input
                      type="checkbox"
                      checked={zoomControl}
                      onchange={(e) => setZoomControl(e.currentTarget.checked)}
                    />
                    <span class="switch-track"></span>
                  </label>
                </div>
              </div>

              <h2>{context.t('Playlist', 'Liste de lecture')}</h2>
              <div class="a-field">
                <div class="a-toggle-row">
                  <div class="a-toggle-text">
                    <span class="a-toggle-label"
                      >{context.t(
                        'Show the open files button',
                        "Afficher le bouton d'ouverture de fichiers",
                      )}</span
                    >
                    <span class="a-help"
                      >{context.t(
                        'A button at the right of the Playlist bar to pick audio files on your computer, then add them to the playlist or play them now. Dragging files onto the playlist works either way.',
                        'Un bouton à droite de la barre de la liste de lecture pour choisir des fichiers audio sur votre ordinateur, puis les ajouter à la liste ou les lire tout de suite. Glisser des fichiers sur la liste fonctionne dans tous les cas.',
                      )}</span
                    >
                  </div>
                  <label class="switch">
                    <input
                      type="checkbox"
                      checked={openFilesButton}
                      onchange={(e) => setOpenFilesButton(e.currentTarget.checked)}
                    />
                    <span class="switch-track"></span>
                  </label>
                </div>
              </div>

              <!-- macOS shows the tray icon in the menu bar: name it the way
                   the user sees it. -->
              <h2>
                {isMac
                  ? context.t('Menu bar', 'Barre des menus')
                  : context.t('System tray', 'Zone de notification')}
              </h2>
              <div class="a-field">
                <div class="a-toggle-row">
                  <div class="a-toggle-text">
                    <span class="a-toggle-label"
                      >{isMac
                        ? context.t(
                            'Show menu bar icon',
                            "Afficher l'icône dans la barre des menus",
                          )
                        : context.t(
                            'Show tray icon',
                            "Afficher l'icône dans la zone de notification",
                          )}</span
                    >
                    <span class="a-help"
                      >{isMac
                        ? context.t(
                            'Show the app icon in the menu bar, with a menu to show the app, open the assistant, or quit. Turn it off to hide the icon.',
                            "Afficher l'icône de l'application dans la barre des menus, avec un menu pour afficher l'application, ouvrir l'assistant ou quitter. Désactivez pour masquer l'icône.",
                          )
                        : context.t(
                            'Show the app icon in the system tray, with a menu to show the app, open the assistant, or quit. Turn it off to hide the icon.',
                            "Afficher l'icône de l'application dans la zone de notification système, avec un menu pour afficher l'application, ouvrir l'assistant ou quitter. Désactivez pour masquer l'icône.",
                          )}</span
                    >
                  </div>
                  <label class="switch">
                    <input
                      type="checkbox"
                      checked={trayIcon}
                      onchange={(e) => setTrayIcon(e.currentTarget.checked)}
                    />
                    <span class="switch-track"></span>
                  </label>
                </div>
              </div>
            {:else if section === 'playback'}
              <h2>{context.t('ReplayGain', 'ReplayGain')}</h2>
              <p class="a-help">
                {context.t(
                  'Plays your tracks at the same loudness, from the ReplayGain values a scanner (foobar2000, MusicBrainz Picard, rsgain...) wrote into their tags. Files without them, and radio streams, play as they are. The values of a file show in its Info (right-click in the playlist).',
                  "Lit vos pistes au même volume sonore, d'après les valeurs ReplayGain qu'un outil d'analyse (foobar2000, MusicBrainz Picard, rsgain...) a écrites dans leurs tags. Les fichiers qui n'en ont pas, et les flux radio, sont lus tels quels. Les valeurs d'un fichier sont dans ses Infos (clic droit dans la liste de lecture).",
                )}
              </p>
              <div class="a-field">
                {#each REPLAYGAIN_OPTIONS as opt (opt.id)}
                  <label class="a-radio a-radio-help">
                    <input
                      type="radio"
                      name="replaygain"
                      checked={replayGain.mode === opt.id}
                      onchange={() => setReplayGain({ mode: opt.id })}
                    />
                    <span class="a-toggle-text">
                      <span>{opt.label()}</span>
                      <span class="a-help">{opt.help()}</span>
                    </span>
                  </label>
                {/each}
              </div>

              <h2>{context.t('Pre-amplification', 'Préamplification')}</h2>
              <p class="a-help">
                {context.t(
                  "Added to the tags' gain: raise it if your tracks play too quiet next to other sounds. The player's volume cannot go past 100%, so a gain that would go higher stops there.",
                  "Ajoutée au gain des tags : montez-la si vos pistes sonnent trop bas à côté d'autres sons. Le volume du lecteur ne peut dépasser 100 % : un gain qui irait plus haut s'arrête là.",
                )}
              </p>
              <div class="a-field">
                <div class="a-range-row">
                  <input
                    class="ui-range"
                    type="range"
                    min={REPLAYGAIN_PREAMP_MIN}
                    max={REPLAYGAIN_PREAMP_MAX}
                    step="0.5"
                    value={replayGain.preamp}
                    disabled={replayGain.mode === 'off'}
                    style="--fill: {((replayGain.preamp - REPLAYGAIN_PREAMP_MIN) /
                      (REPLAYGAIN_PREAMP_MAX - REPLAYGAIN_PREAMP_MIN)) *
                      100}%"
                    aria-label={context.t('Pre-amplification', 'Préamplification')}
                    aria-valuetext={formatDb(replayGain.preamp)}
                    oninput={(e) => setReplayGain({ preamp: Number(e.currentTarget.value) }, false)}
                    onchange={(e) => setReplayGain({ preamp: Number(e.currentTarget.value) })}
                    ondblclick={() => setReplayGain({ preamp: DEFAULT_REPLAYGAIN.preamp })}
                  />
                  <span class="a-range-value">{formatDb(replayGain.preamp)}</span>
                </div>
              </div>
            {:else if section === 'recording'}
              <h2>{context.t('Recording folder', "Dossier d'enregistrement")}</h2>
              <p class="a-help">
                {context.t(
                  "Where the streams you record (the player's red button) are saved, one file per recording, named after the stream and the time it started.",
                  "Où sont enregistrés les flux que vous enregistrez (le bouton rouge du lecteur), un fichier par enregistrement, nommé d'après le flux et l'heure de début.",
                )}
              </p>
              <div class="a-field">
                <div class="a-folder-row">
                  <input
                    class="a-input a-mono"
                    type="text"
                    spellcheck="false"
                    value={recordingFolder}
                    placeholder={context.t('No folder chosen', 'Aucun dossier choisi')}
                    aria-label={context.t('Recording folder', "Dossier d'enregistrement")}
                    onchange={(e) => setRecordingFolder(e.currentTarget.value)}
                  />
                  {#if tw()?.pickFolder}
                    <button class="a-btn" type="button" onclick={chooseRecordingFolder}>
                      {context.t('Choose…', 'Choisir…')}
                    </button>
                  {/if}
                </div>
                {#if recordingFolderError}
                  <p class="a-error">{recordingFolderError}</p>
                {/if}
              </div>
            {:else if section === 'shortcuts'}
              <h2>{context.t('Global shortcuts', 'Raccourcis globaux')}</h2>
              <p class="a-help">
                {context.t(
                  'Keys that control the player from anywhere, even while another app is in front. Click a key to change it, then press the new combination: Escape cancels, Backspace removes it.',
                  'Des touches qui contrôlent le lecteur de partout, même quand une autre application est au premier plan. Cliquez sur une touche pour la changer, puis tapez la nouvelle combinaison : Échap annule, Retour arrière la retire.',
                )}
              </p>
              {#if !shortcuts}
                <p class="a-help">
                  {context.t(
                    'Not available here (the app is not running in its desktop window).',
                    "Non disponible ici (l'application ne tourne pas dans sa fenêtre de bureau).",
                  )}
                </p>
              {:else}
                <div class="a-field a-shortcuts">
                  {#each SHORTCUT_ACTIONS as a (a.id)}
                    {@const accel = shortcuts.keys?.[a.id] ?? ''}
                    <div class="a-shortcut-row">
                      <span class="a-toggle-label">{a.label()}</span>
                      <button
                        class="a-key"
                        class:capturing={capturing === a.id}
                        type="button"
                        onclick={() => (capturing === a.id ? endCapture() : startCapture(a.id))}
                        >{capturing === a.id
                          ? context.t('Press the keys…', 'Tapez les touches…')
                          : showAccel(accel)}</button
                      >
                      <button
                        class="a-btn a-btn-ghost"
                        type="button"
                        disabled={capturing != null || accel === shortcuts.defaults?.[a.id]}
                        onclick={() => endCapture(a.id, shortcuts.defaults?.[a.id])}
                        >{context.t('Default', 'Par défaut')}</button
                      >
                      {#if shortcuts.status?.[a.id] === 'taken' && capturing == null}
                        <span class="a-error a-shortcut-note"
                          >{context.t(
                            'Not available: another app or the system already uses this combination.',
                            'Indisponible : une autre application ou le système utilise déjà cette combinaison.',
                          )}</span
                        >
                      {/if}
                    </div>
                  {/each}
                  {#if shortcutError}
                    <p class="a-error">{shortcutError}</p>
                  {/if}
                </div>
              {/if}
            {:else if section === 'open-with'}
              <h2>{context.t('Suggested for these files', 'Proposée pour ces fichiers')}</h2>
              <p class="a-help">
                {context.t(
                  'Your file manager lists this app right in the “Open with” menu of these files.',
                  'Votre gestionnaire de fichiers propose cette application directement dans le menu « Ouvrir avec » de ces fichiers.',
                )}
              </p>
              <div class="a-field">
                {#if fileTypes.length}
                  <ul class="a-chips">
                    {#each fileTypes as ext (ext)}
                      <li class="a-chip">.{ext}</li>
                    {/each}
                  </ul>
                {:else}
                  <p class="a-empty">
                    {context.t('No file types yet.', 'Aucun type de fichier pour l’instant.')}
                  </p>
                {/if}
                <p class="a-help">
                  {context.t(
                    'Any other file still opens with it:',
                    'Tout autre fichier s’ouvre quand même avec elle :',
                  )}
                  {context.t(openWithHow.other.en, openWithHow.other.fr)}
                </p>
              </div>
              <div class="a-field">
                <div>
                  <button class="ui-btn assistant" type="button" onclick={askForFileType}>
                    <span class="btn-mark" aria-hidden="true"><AssistantMark /></span>
                    {context.t(
                      'Ask the Assistant for a new file type',
                      'Demander un nouveau type de fichier à l’Assistant',
                    )}
                  </button>
                </div>
                <p class="a-help">
                  {context.t(
                    'A new file type is added once you apply the change.',
                    'Un nouveau type de fichier est ajouté une fois la modification appliquée.',
                  )}
                </p>
              </div>
              <h2>{context.t('Make it the default', 'En faire l’application par défaut')}</h2>
              <p class="a-help">
                {context.t(
                  'Only you can do this, in your file manager:',
                  'Vous seul pouvez le faire, dans votre gestionnaire de fichiers :',
                )}
              </p>
              <div class="a-field">
                <p class="a-steps">
                  {context.t(openWithHow.makeDefault.en, openWithHow.makeDefault.fr)}
                </p>
              </div>
            {:else if section === 'language'}
              <h2>{context.t('Interface language', "Langue de l'interface")}</h2>
              <p class="a-help">
                {context.t(
                  "This app's language. Separate from the assistant panel's language.",
                  "La langue de cette application. Distincte de la langue du panneau de l'assistant.",
                )}
              </p>
              <div class="a-field">
                <label class="a-radio">
                  <input
                    type="radio"
                    name="lang"
                    checked={currentLang === 'en'}
                    onchange={() => setLang('en')}
                  />
                  <span>English</span>
                </label>
                <label class="a-radio">
                  <input
                    type="radio"
                    name="lang"
                    checked={currentLang === 'fr'}
                    onchange={() => setLang('fr')}
                  />
                  <span>Français</span>
                </label>
              </div>
            {/if}
          </div>
        </div>
      </div>
    </div>
  </div>
{/if}

<style>
  /*
   * --- Shared dialog chrome, matching the assistant's Settings modal. The
   *     app's theme (nativeTheme in the main process) drives
   *     prefers-color-scheme, so the dark variants use
   * @media instead of the assistant's html[data-theme] attribute. ---
   */
  .a-set-scrim {
    position: fixed;
    /*
     * Start BELOW the app's 32px titlebar (like the assistant's modal) so the
     * modal never covers it: otherwise, at high zoom the growing card overlaps
     * the titlebar, and the OS drag region + native traffic lights on top of
     * that area swallow clicks on the modal's own close dot. 32px scales with
     * the window zoom exactly as the titlebar does, so they stay aligned at
     * every zoom.
     */
    inset: 32px 0 0 0;
    z-index: 1000;
    display: grid;
    place-items: center;
    padding: 12px;
    background: rgba(0, 0, 0, 0.45);
  }
  .a-settings {
    /*
     * Fill the whole area below the titlebar, with a ~32px margin all around
     * (the scrim's 12px padding + 20px of its own).
     */
    width: calc(100% - 40px);
    height: calc(100% - 40px);
    display: flex;
    flex-direction: column;
    background: #f4f4f5;
    color: #1a1a1a;
    border: 1px solid #c4c4cc;
    border-radius: 10px;
    box-shadow: 0 16px 50px rgba(0, 0, 0, 0.55);
    overflow: hidden;
    /*
     * The app's <body> sets no font, so it falls back to the browser default
     * (serif).
     * Pin system-ui to match the assistant's Settings modal (its root sets
     * system-ui).
     */
    font-family: system-ui, sans-serif;
  }
  .a-set-top {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 12px;
    border-bottom: 1px solid #d4d4d8;
  }
  .a-set-title {
    margin: 0;
    font-size: 13px;
    font-weight: 700;
    color: #000;
  }
  .a-set-x {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: none;
    background: transparent;
    color: #6b6b73;
    border-radius: 4px;
    cursor: pointer;
  }
  .a-set-x svg {
    width: 15px;
    height: 15px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
  }
  .a-set-x:hover {
    background: rgba(0, 0, 0, 0.05);
    color: #1a1a1a;
  }
  /*
   * macOS: the close control moves top-left and becomes a red traffic-light dot
   * (mirroring the native window buttons); the darker × appears only on hover,
   * like the real macOS close button.
   */
  .a-set-top.is-mac {
    justify-content: flex-start;
    /*
     * Fixed real gap + left inset from the dot, counter-scaled so the title
     * keeps constant clearance at every zoom (the dot itself is a fixed real
     * size - see below).
     */
    gap: calc(9px / var(--set-zoom, 1));
    padding-left: calc(14px / var(--set-zoom, 1));
  }
  .a-set-top.is-mac .a-set-x {
    order: -1;
    /*
     * Like the native traffic lights, the dot must NOT scale with the window
     * zoom: dividing every dimension by --set-zoom (the window zoom factor)
     * holds a CONSTANT ~13 REAL-px dot at any zoom. Vertical centering is
     * automatic - the flex header is align-items: center.
     */
    flex: 0 0 auto;
    width: calc(13px / var(--set-zoom, 1));
    height: calc(13px / var(--set-zoom, 1));
    border-radius: 50%;
    background: #ff5f57;
    border: calc(0.5px / var(--set-zoom, 1)) solid rgba(0, 0, 0, 0.15);
    color: rgba(60, 0, 0, 0.6);
  }
  .a-set-top.is-mac .a-set-x svg {
    width: calc(9px / var(--set-zoom, 1));
    height: calc(9px / var(--set-zoom, 1));
    stroke-width: 2.6;
    opacity: 0;
  }
  .a-set-top.is-mac .a-set-x:hover {
    background: #ff5f57;
    color: rgba(60, 0, 0, 0.65);
  }
  .a-set-top.is-mac .a-set-x:hover svg {
    opacity: 1;
  }
  .a-set-body {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    overflow: hidden;
  }
  .a-set-nav {
    flex: 0 0 180px;
    min-width: 0;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    padding: 8px;
    gap: 2px;
    overflow: auto;
  }
  /*
   * Drag handle between the section list and the content (onResizeNav): a 1px
   * divider with a wider invisible hit strip, accented on hover / drag /
   * keyboard focus.
   */
  .a-set-nav-resize {
    position: relative;
    flex: 0 0 1px;
    z-index: 1;
    background: #d4d4d8;
    cursor: col-resize;
    touch-action: none;
    outline: none;
    transition: box-shadow 0.12s ease;
  }
  .a-set-nav-resize::before {
    content: '';
    position: absolute;
    inset: 0 -4px;
  }
  .a-set-nav-resize:hover,
  .a-set-nav-resize:active,
  .a-set-nav-resize:focus-visible {
    background: #565663;
    box-shadow: 0 0 0 1px #565663;
  }
  .a-set-nav-item {
    overflow-wrap: anywhere;
    width: 100%;
    text-align: left;
    padding: 7px 10px;
    background: transparent;
    color: #6b6b73;
    border: 0;
    border-radius: 6px;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  .a-set-nav-item:hover {
    background: rgba(0, 0, 0, 0.05);
    color: #1a1a1a;
  }
  .a-set-nav-item.active {
    background: #e8e8ea;
    color: #1a1a1a;
    font-weight: 600;
  }
  /*
   * The sections' layout (mirrors the assistant's Settings): each section is a
   * page - a title (the sidebar label), then groups: an h2 heading, an optional
   * description (.a-help) and the group's settings in ONE card, its fields
   * separated by hairlines. Svelte blocks add no DOM wrappers, so a run of
   * ADJACENT .a-field siblings in the column forms one card; anything between
   * two fields starts a new one. The column is capped and centered so lines
   * stay readable in the full-size modal.
   */
  .a-set-pane {
    flex: 1 1 auto;
    min-width: 0;
    padding: 22px 28px 36px;
    overflow: auto;
    background: #f4f4f5;
  }
  .a-set-col {
    --set-gap: 10px;
    max-width: 860px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: var(--set-gap);
  }
  .a-set-col p {
    margin: 0;
  }
  .a-set-page-title {
    margin: 0;
    font-size: 20px;
    font-weight: 650;
    letter-spacing: -0.01em;
    color: #111114;
  }
  .a-set-note {
    margin: -4px 0 0;
    font-size: 12px;
    color: #6b6b73;
  }
  .a-set-col > h2 {
    margin: 20px 0 0;
  }
  .a-set-col h2 {
    font-size: 14px;
    font-weight: 650;
    color: #18181b;
  }
  .a-set-note + h2 {
    margin-top: 10px;
  }
  .a-set-col > .a-help {
    font-size: 12px;
    line-height: 1.5;
  }
  .a-set-col > h2 + .a-help {
    margin-top: -4px;
  }
  .a-set-col > .a-field {
    padding: 12px 14px;
    background: #fff;
    border: 1px solid #e0e0e5;
    border-radius: 10px;
  }
  /*
   * :global so Svelte keeps these two rules even when no section has two fields
   * in a row.
   */
  .a-set-col > :global(.a-field:has(+ .a-field)) {
    border-bottom-left-radius: 0;
    border-bottom-right-radius: 0;
  }
  .a-set-col > :global(.a-field + .a-field) {
    margin-top: calc(-1 * var(--set-gap) - 1px);
    border-top-left-radius: 0;
    border-top-right-radius: 0;
  }

  /* Info list (About). */
  .a-info {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
  }
  .a-info > div {
    display: flex;
    gap: 10px;
  }
  .a-info dt {
    flex: 0 0 118px;
    color: #6b6b73;
  }
  .a-info dd {
    margin: 0;
    word-break: break-word;
  }
  /* The About page's link to tweakable.app (opened in the user's browser). */
  .a-link {
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }
  .a-link:hover {
    opacity: 0.75;
  }
  .a-mono {
    font-family: ui-monospace, 'DejaVu Sans Mono', monospace;
    font-size: 12px;
  }

  /* Fields, radios, help - same shapes as the assistant modal. */
  .a-field {
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: 13px;
  }
  .a-radio {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
    cursor: pointer;
  }
  .a-help {
    font-size: 11px;
    color: #6b6b73;
  }
  /* A radio with a help line under its label (Playback > ReplayGain). */
  .a-radio-help {
    align-items: flex-start;
  }
  .a-radio-help input {
    margin-top: 2px;
  }
  /* A slider with its value at the right (Playback > Pre-amplification). */
  .a-range-row {
    display: flex;
    align-items: center;
    gap: 10px;
    max-width: 360px;
  }
  .a-range-row .ui-range {
    flex: 1;
  }
  .a-range-value {
    min-width: 52px;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  /* A text field with a button beside it (Recording > folder + Choose...). */
  .a-folder-row {
    display: flex;
    gap: 8px;
  }
  .a-input {
    flex: 1;
    min-width: 0;
    padding: 6px 9px;
    border: 1px solid #c4c4cc;
    border-radius: 6px;
    background: #fff;
    color: inherit;
  }
  .a-input:focus {
    outline: 2px solid #565663;
    outline-offset: -1px;
  }
  .a-error {
    margin: 0;
    font-size: 12px;
    color: #cf2331;
  }
  /* Shortcuts: action name, its key (click to change), Default. */
  .a-shortcut-row {
    display: grid;
    grid-template-columns: 140px 190px auto;
    align-items: center;
    gap: 6px 10px;
  }
  .a-shortcut-row .a-btn {
    align-self: center;
    justify-self: start;
    padding: 5px 10px;
  }
  .a-shortcut-note {
    grid-column: 2 / -1;
  }
  .a-key {
    font: inherit;
    font-family: ui-monospace, 'DejaVu Sans Mono', monospace;
    font-size: 12px;
    padding: 6px 9px;
    border: 1px solid #c4c4cc;
    border-radius: 6px;
    background: #fff;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .a-key:hover {
    border-color: #a9a9b3;
  }
  .a-key.capturing {
    outline: 2px solid #565663;
    outline-offset: -1px;
    font-family: inherit;
    color: #6b6b73;
  }
  /*
   * Toggle row + switch - same shapes as the assistant's Settings modal, so the
   * two feel like one product.
   */
  .a-toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .a-toggle-text {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .a-toggle-label {
    font-size: 13px;
  }
  .switch {
    position: relative;
    display: inline-flex;
    flex: 0 0 auto;
    width: 40px;
    height: 22px;
    cursor: pointer;
  }
  .switch input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
  .switch-track {
    flex: 1;
    border-radius: 999px;
    background: #c4c4cc;
    transition: background 0.15s;
  }
  .switch-track::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
    transition: transform 0.15s;
  }
  .switch input:checked + .switch-track {
    /*
     * Green when on, like every Tweakable settings screen (the Assistant's
     * too).
     */
    background: #4f9d69;
  }
  .switch input:checked + .switch-track::after {
    transform: translateX(18px);
  }
  /*
   * A switch that cannot be used right now (the aurora in the light theme):
   * dimmed (its track only, not its hover popup).
   */
  .switch:has(input:disabled) {
    cursor: not-allowed;
  }
  .switch input:disabled {
    cursor: not-allowed;
  }
  .switch input:disabled + .switch-track {
    opacity: 0.45;
  }
  /*
   * Its hover popup, above it and aligned to its right end, with a small arrow
   * pointing at it.
   */
  .switch-tip {
    position: absolute;
    right: -6px;
    bottom: calc(100% + 9px);
    z-index: 1;
    padding: 5px 9px;
    font-size: 12px;
    font-weight: 500;
    line-height: 1.3;
    white-space: nowrap;
    color: #fff;
    background: #2b2b31;
    border-radius: 6px;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.22);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.12s;
  }
  .switch-tip::after {
    content: '';
    position: absolute;
    top: 100%;
    right: 16px;
    border: 5px solid transparent;
    border-top-color: #2b2b31;
  }
  .switch:hover .switch-tip {
    opacity: 1;
  }
  @media (prefers-reduced-motion: reduce) {
    .switch-track,
    .switch-track::after {
      transition: none;
    }
  }

  /*
   * Buttons: "raised", as in the assistant's Settings modal - a slight
   * top-to-bottom gradient, a top highlight and a small drop shadow. The
   * primary is the brand orange; the ghost is the secondary.
   */
  .a-btn {
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    padding: 7px 12px;
    border: 1px solid #a8481f;
    border-radius: 6px;
    background: linear-gradient(#d0623a, #bb4f28);
    color: #fff;
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.22),
      0 1px 2px rgba(0, 0, 0, 0.22);
    cursor: pointer;
    align-self: flex-start;
  }
  .a-btn:hover:not(:disabled) {
    background: linear-gradient(#c2552e, #ab4521);
  }
  .a-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .a-btn.a-btn-ghost {
    background: linear-gradient(#fff, #f1f1f4);
    color: #1f1f26;
    font-weight: 400;
    border-color: #c6c6ce;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
  }
  .a-btn.a-btn-ghost:hover:not(:disabled) {
    background: linear-gradient(#fafafb, #e8e8ec);
    border-color: #b4b4bd;
  }

  /*
   * Open with: the declared extensions as chips, then the OS's own "make it the
   * default" steps.
   */
  .a-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 2px 0;
    list-style: none;
  }
  .a-chip {
    padding: 2px 9px;
    font-size: 12px;
    font-family: ui-monospace, monospace;
    background: var(--hover);
    border: 1px solid var(--border);
    border-radius: 999px;
  }
  .a-steps {
    font-size: 13px;
    line-height: 1.5;
  }
  .btn-mark {
    display: inline-flex;
  }
  .btn-mark :global(svg) {
    width: 15px;
    height: 15px;
  }

  .a-empty {
    margin: 0;
    padding: 14px;
    border: 1px dashed #d4d4d8;
    border-radius: 6px;
    font-size: 12px;
    line-height: 1.5;
    color: #6b6b73;
    text-align: center;
  }

  /*
   * Dark theme - the assistant modal's dark colors, under prefers-color-scheme:
   * the app's own theme setting (nativeTheme in the main process) is what
   * drives it.
   */
  @media (prefers-color-scheme: dark) {
    .a-settings {
      background: #232327;
      color: #f0f0f2;
      border-color: #3a3a40;
    }
    .a-set-top {
      border-bottom-color: #3a3a40;
    }
    .a-set-title,
    .a-set-page-title,
    .a-set-col h2 {
      color: #f0f0f2;
    }
    .a-set-x {
      color: #a0a0a8;
    }
    .a-set-x:hover {
      background: rgba(255, 255, 255, 0.08);
      color: #f0f0f2;
    }
    .a-set-nav-resize {
      background: #3a3a40;
    }
    .a-set-nav-resize:hover,
    .a-set-nav-resize:active,
    .a-set-nav-resize:focus-visible {
      background: #a0a0a8;
      box-shadow: 0 0 0 1px #a0a0a8;
    }
    .a-set-col > .a-field {
      background: #2b2b30;
      border-color: #3a3a41;
    }
    .a-set-nav-item {
      color: #a0a0a8;
    }
    .a-set-nav-item:hover {
      background: rgba(255, 255, 255, 0.08);
      color: #f0f0f2;
    }
    .a-set-nav-item.active {
      background: #33333a;
      color: #f0f0f2;
    }
    .a-set-pane {
      background: #232327;
    }
    .a-set-note,
    .a-help,
    .a-info dt {
      color: #a0a0a8;
    }
    .switch-track {
      background: #45454d;
    }
    .switch input:checked + .switch-track {
      background: #5aa878;
    }
    .a-input {
      background: #1b1b1f;
      border-color: #45454d;
    }
    .a-input:focus {
      outline-color: #8a8a96;
    }
    .a-key {
      background: #1b1b1f;
      border-color: #45454d;
    }
    .a-key:hover {
      border-color: #5a5a63;
    }
    .a-key.capturing {
      outline-color: #8a8a96;
      color: #a0a0a8;
    }
    .a-error {
      color: #ff6b6b;
    }
    .a-btn.a-btn-ghost {
      background: linear-gradient(#46464e, #393940);
      color: #ededf1;
      border-color: #55555e;
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.06),
        0 1px 2px rgba(0, 0, 0, 0.45);
    }
    .a-btn.a-btn-ghost:hover:not(:disabled) {
      background: linear-gradient(#4f4f58, #424249);
      border-color: #66666f;
    }
    .a-empty {
      border-color: #3a3a40;
      color: #a0a0a8;
    }
  }
</style>
