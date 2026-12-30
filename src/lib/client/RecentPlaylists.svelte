<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // RecentPlaylists.svelte - the Playlist bar's "Recent" menu: the playlists
  // replaced or cleared after something in them was played (kept by the
  // backend, /api/recent), the latest first. Each row tells what it is (the
  // album, the folder, or its first title and how many more), where it was
  // left (track, time - or "Finished") and when. A click (or Enter) continues
  // it: it replaces the playlist and plays from there (from its start when
  // heard to its end). Its "x" forgets it.
  //
  // It opens under the button (`x` = the button's right edge, `y` = under it),
  // moved back inside the window if it would overflow. Like a ContextMenu it
  // closes on a click elsewhere, Escape, resizing or the window losing focus,
  // and Up / Down move between the rows. Unlike one: a press on its own button
  // is not "elsewhere" (that button's click closes it), scrolling does not
  // close it, and a click on a row closes it only once the playlist is
  // continued (an error stays shown in it).
  //============================================================================

  import { onMount, tick } from 'svelte';
  import { getAppContext } from '$lib/common/context.svelte';
  import { leftAt, type RecentPlaylist } from '$lib/common/recent';
  import type { Playback } from './playback.svelte';
  import Icon from './Icon.svelte';
  import { swallowSecondClick } from './clickThrough';

  interface Props {
    x: number;
    y: number;
    playback: Playback;
    /**
     * The button that opened it: a press on it is not "elsewhere" (its own
     * click closes the menu).
     */
    anchor?: HTMLElement;
    onClose: () => void;
  }
  const { x, y, playback, anchor, onClose }: Props = $props();

  const context = getAppContext();
  const t = context.t.bind(context);
  const heading = $derived(
    t(
      'Recent playlists',
      'Listes récentes',
      'Letzte Wiedergabelisten',
      'Listas recientes',
      '最近のプレイリスト',
    ),
  );

  let list: RecentPlaylist[] | null = $state(null);
  let error = $state('');
  let busy = $state(false);

  let menuEl: HTMLElement | undefined = $state();
  // svelte-ignore state_referenced_locally
  let left = $state(x);
  // svelte-ignore state_referenced_locally
  let top = $state(y);

  /**
   * Where a recent playlist was left, in a few words: "Track 5 of 12 - 2:31",
   * or "Finished - 12 tracks" once heard to its end ('' for a single track
   * left at its start).
   */
  function whereLeft(recent: RecentPlaylist): string {
    const { track, count, time } = leftAt(recent);
    if (recent.finished) {
      return count > 1
        ? t(
            `Finished - ${count} tracks`,
            `Terminée - ${count} pistes`,
            `Zu Ende gehört - ${count} Titel`,
            `Terminada (${count} pistas)`,
            `再生完了：${count}曲`,
          )
        : t('Finished', 'Terminée', 'Zu Ende gehört', 'Terminada', '再生完了');
    }
    if (count <= 1) return time;
    return time
      ? t(
          `Track ${track} of ${count} - ${time}`,
          `Piste ${track} sur ${count} - ${time}`,
          `Titel ${track} von ${count} - ${time}`,
          `Pista ${track} de ${count} (${time})`,
          `${count}曲中${track}曲目（${time}）`,
        )
      : t(
          `Track ${track} of ${count}`,
          `Piste ${track} sur ${count}`,
          `Titel ${track} von ${count}`,
          `Pista ${track} de ${count}`,
          `${count}曲中${track}曲目`,
        );
  }

  /**
   * A row's detail line: where it was left, then when ("Track 5 of 12 - 2:31 ·
   * 5 minutes ago").
   */
  function detail(recent: RecentPlaylist): string {
    const where = whereLeft(recent);
    const when = ago(recent.savedAt);
    if (!where) return when;
    return t(
      `${where} · ${when}`,
      `${where} · ${when}`,
      `${where} · ${when}`,
      `${where} · ${when}`,
      `${where}・${when}`,
    );
  }

  /**
   * When it was left, as "5 minutes ago", "yesterday"...
   */
  function ago(ms: number): string {
    const rtf = new Intl.RelativeTimeFormat(context.getCurrentLang(), { numeric: 'auto' });
    const minutes = Math.round((ms - Date.now()) / 60_000);
    if (Math.abs(minutes) < 1)
      return t('just now', "à l'instant", 'gerade eben', 'ahora mismo', 'たった今');
    if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute');
    const hours = Math.round(minutes / 60);
    if (Math.abs(hours) < 24) return rtf.format(hours, 'hour');
    const days = Math.round(hours / 24);
    if (Math.abs(days) < 30) return rtf.format(days, 'day');
    const months = Math.round(days / 30);
    if (Math.abs(months) < 12) return rtf.format(months, 'month');
    return rtf.format(Math.round(days / 365), 'year');
  }

  /**
   * Put the menu under the button, its right edge on the button's, and inside
   * the window.
   */
  async function place() {
    await tick();
    if (!menuEl) return;
    const r = menuEl.getBoundingClientRect();
    const margin = 4;
    left = Math.max(margin, Math.min(x - r.width, window.innerWidth - r.width - margin));
    top = Math.max(margin, Math.min(y, window.innerHeight - r.height - margin));
  }

  const rows = () => [...(menuEl?.querySelectorAll<HTMLButtonElement>('button.recent') ?? [])];

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = rows();
    if (!all.length) return;
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? (i + 1) % all.length : (i - 1 + all.length) % all.length;
    all[next]?.focus();
  }

  async function load() {
    try {
      list = await playback.listRecent();
    } catch {
      list = [];
      error = t(
        'The recent playlists could not be read.',
        "Les listes récentes n'ont pas pu être lues.",
        'Die letzten Wiedergabelisten konnten nicht gelesen werden.',
        'No se pudieron leer las listas recientes.',
        '最近のプレイリストを読み取れませんでした。',
      );
    }
    await place();
    rows()[0]?.focus();
  }

  async function continueIt(recent: RecentPlaylist) {
    // The menu goes away: a double-click's second click must not play the
    // Playlist row under it.
    swallowSecondClick();
    if (busy) return;
    busy = true;
    error = '';
    try {
      await playback.restoreRecent(recent.id);
      onClose();
    } catch (err) {
      // The backend's message (in the page's language): its files are gone...
      error =
        err instanceof Error && err.message
          ? err.message
          : t(
              'It could not be continued.',
              "Elle n'a pas pu être reprise.",
              'Sie konnte nicht fortgesetzt werden.',
              'No se pudo continuar.',
              '続きから再生できませんでした。',
            );
      await place();
    } finally {
      busy = false;
    }
  }

  async function forget(recent: RecentPlaylist) {
    // The next row moves up under the pointer: a double-click must not forget
    // it too.
    swallowSecondClick();
    error = '';
    try {
      await playback.forgetRecent(recent.id);
      list = (list ?? []).filter((r) => r.id !== recent.id);
      await place();
    } catch {
      error = t(
        'It could not be removed.',
        "Elle n'a pas pu être retirée.",
        'Sie konnte nicht entfernt werden.',
        'No se pudo quitar.',
        '削除できませんでした。',
      );
    }
  }

  onMount(() => {
    void load();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!menuEl?.contains(target) && !anchor?.contains(target)) onClose();
    };
    const close = () => onClose();
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  });
</script>

<div
  class="menu"
  role="dialog"
  tabindex="-1"
  aria-label={heading}
  style="left: {left}px; top: {top}px"
  bind:this={menuEl}
  onkeydown={onKey}
  oncontextmenu={(e) => e.preventDefault()}
>
  <h3 class="head">{heading}</h3>
  {#if list === null}
    <p class="note">
      {t('Loading…', 'Chargement…', 'Wird geladen…', 'Cargando…', '読み込んでいます…')}
    </p>
  {:else if !list.length && !error}
    <p class="note">
      {t(
        'None yet. A playlist you played shows up here once it is replaced, so you can continue it later.',
        'Aucune pour le moment. Une liste que vous avez écoutée apparaît ici quand elle est remplacée, pour la reprendre plus tard.',
        'Noch keine. Eine Wiedergabeliste, die du abgespielt hast, erscheint hier, sobald sie ersetzt wird, damit du sie später fortsetzen kannst.',
        'Aún no hay ninguna. Una lista que reprodujiste aparece aquí cuando se reemplaza, para que puedas continuarla más tarde.',
        'まだありません。再生したプレイリストは、置き換えられるとここに表示され、後で続きから再生できます。',
      )}
    </p>
  {:else}
    <ul class="list">
      {#each list as recent (recent.id)}
        <li class="row">
          <button
            class="recent"
            type="button"
            disabled={busy}
            title={recent.finished
              ? t(
                  'Play it again from the start',
                  'La réécouter depuis le début',
                  'Noch einmal von vorne abspielen',
                  'Volver a reproducirla desde el principio',
                  '最初から再生',
                )
              : t(
                  `Continue at: ${recent.current}`,
                  `Reprendre à : ${recent.current}`,
                  `Fortsetzen bei: ${recent.current}`,
                  `Continuar en: ${recent.current}`,
                  `続きから再生：${recent.current}`,
                )}
            onclick={() => void continueIt(recent)}
          >
            <span class="label">{recent.label}</span>
            <span class="detail">{detail(recent)}</span>
          </button>
          <button
            class="ui-icon-btn forget"
            type="button"
            title={t(
              'Remove from the list',
              'Retirer de la liste',
              'Aus der Liste entfernen',
              'Quitar de la lista',
              'リストから削除',
            )}
            aria-label={t(
              `Remove ${recent.label}`,
              `Retirer ${recent.label}`,
              `${recent.label} entfernen`,
              `Quitar ${recent.label}`,
              `「${recent.label}」を削除`,
            )}
            onclick={() => void forget(recent)}
          >
            <Icon name="close" size={14} />
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  {#if error}
    <p class="note error">{error}</p>
  {/if}
</div>

<style>
  .menu {
    position: fixed;
    z-index: 1100;
    box-sizing: border-box;
    width: min(360px, calc(100vw - 8px));
    padding: 4px;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    color: var(--text);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
    /* Drawn outside the page's layout: its font is not inherited. */
    font-family: system-ui, sans-serif;
    font-size: 0.85rem;
  }
  .head {
    margin: 0;
    padding: 6px 10px 4px;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .list {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 2px;
    border-radius: 4px;
  }
  .row:hover,
  .row:focus-within {
    background: var(--hover);
  }
  .recent {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 6px 10px;
    font: inherit;
    text-align: left;
    color: inherit;
    background: transparent;
    border: none;
    border-radius: 4px;
    cursor: pointer;
  }
  .recent:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .recent:disabled {
    cursor: progress;
  }
  .label,
  .detail {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .label {
    font-weight: 600;
  }
  .detail {
    font-size: 0.78rem;
    color: var(--muted);
  }
  .forget {
    margin-right: 4px;
    opacity: 0.6;
  }
  .row:hover .forget,
  .forget:focus-visible {
    opacity: 1;
  }
  .note {
    margin: 0;
    padding: 6px 10px 8px;
    color: var(--muted);
    line-height: 1.35;
  }
  .error {
    color: var(--danger);
  }
</style>
