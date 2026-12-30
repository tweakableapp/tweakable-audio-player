<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // StreamsList.svelte - the left panel: the online streams (radios), by name,
  // with separator lines to group them. Stored in the app's database
  // (/api/streams).
  //
  // - The "+" in the panel's header (+page.svelte, which calls openAddMenu)
  //   offers "Stream..." (StreamDialog: a name, a URL and an optional web site)
  //   and "Separator" (a line). New entries go at the TOP of the list, selected
  //   and scrolled into view.
  // - A click selects a stream; a double-click (or Enter) REPLACES the playlist
  //   with it and plays it.
  // - A right-click opens a menu: Play, Add to the playlist, Go to site (when
  //   the stream has one: opened in the browser), Edit..., Set image... /
  //   Remove image, Delete... (asks first). The Delete key deletes the focused
  //   stream (asks first) or separator.
  // - Drag a stream onto the Playlist to add it there (where it is dropped), or
  //   onto the Player to REPLACE the playlist with it and play it.
  // - Drag an entry (a stream or a separator) to move it: an accent line shows
  //   where it will land; the new order is saved at once (shown first, put back
  //   if the save fails).
  // - Set image... opens the system's file picker; the picture is shrunk
  //   (imageResize.ts), stored with the stream, and shown as the album art
  //   while the stream plays.
  // - Resting the pointer 500 ms on a name cut by the ellipsis pops a tooltip
  //   with the whole name (Tooltip.svelte), above the stream.
  //============================================================================

  import { tick, untrack } from 'svelte';
  import { getAppContext } from '$lib/common/context.svelte';
  import type { StreamEntry } from '$lib/common/streams';
  import type { Playback } from './playback.svelte';
  import ContextMenu, { type MenuItem } from './ContextMenu.svelte';
  import StreamDialog from './StreamDialog.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import { shrinkImage } from './imageResize';
  import { STREAM_DRAG_TYPE } from './fileDrop.svelte';
  import Tooltip from './Tooltip.svelte';
  import { HoverTip } from './hoverTip.svelte';

  interface Props {
    /**
     * The list loaded with the page (+page.server.ts).
     */
    initial: StreamEntry[];
    playback: Playback;
  }
  const { initial, playback }: Props = $props();
  const context = getAppContext();

  // svelte-ignore state_referenced_locally
  let streams: StreamEntry[] = $state(initial);
  let selectedId: number | null = $state(null);
  let message = $state('');
  let listEl: HTMLElement | undefined = $state();

  /**
   * A name cut by the ellipsis shows whole in a tooltip (Tooltip.svelte) once
   * the pointer rests on it; it closes when the list changes, and shows again
   * after the delay if the pointer still rests on the same name.
   */
  const tips = new HoverTip();
  $effect(() => {
    void streams;
    untrack(tips.refresh);
  });

  // --- Backend ---
  /**
   * Sends a change to /api/streams; the list it sends back replaces ours.
   * `body` is sent as JSON, or as is for a Blob (an image). Resolves to an
   * error message, or null when it worked.
   */
  async function send(method: string, path: string, body?: unknown): Promise<string | null> {
    try {
      const blob = body instanceof Blob;
      const res = await fetch(`${path}?lang=${context.getCurrentLang()}`, {
        method,
        headers: body ? { 'content-type': blob ? body.type : 'application/json' } : undefined,
        body: body ? (blob ? body : JSON.stringify(body)) : undefined,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return (
          data?.message ??
          context.t(
            'Something went wrong.',
            'Une erreur est survenue.',
            'Etwas ist schiefgelaufen.',
            'Algo salió mal.',
            '問題が発生しました。',
          )
        );
      }
      streams = data as StreamEntry[];
      return null;
    } catch {
      return context.t(
        'The app is not responding.',
        "L'application ne répond pas.",
        'Die App reagiert nicht.',
        'La app no responde.',
        'アプリが応答していません。',
      );
    }
  }

  /**
   * --- Adding, editing, deleting ---
   */
  let dialog: { stream: StreamEntry | null } | null = $state(null);
  let confirmDelete: StreamEntry | null = $state(null);

  async function saveStream(name: string, url: string, site: string): Promise<string | null> {
    const editing = dialog?.stream;
    if (editing) return send('PUT', `/api/streams/${editing.id}`, { name, url, site });
    const error = await send('POST', '/api/streams', { kind: 'stream', name, url, site });
    if (!error) await showNewEntry();
    return error;
  }

  async function addSeparator() {
    message = (await send('POST', '/api/streams', { kind: 'separator' })) ?? '';
    if (!message) await showNewEntry();
  }

  /**
   * Select the entry just added (the first one) and bring it into view.
   */
  async function showNewEntry() {
    selectedId = streams[0]?.id ?? null;
    await tick();
    rowOf(selectedId)?.scrollIntoView({ block: 'nearest' });
  }

  async function remove(entry: StreamEntry) {
    const index = streams.findIndex((s) => s.id === entry.id);
    const error = await send('DELETE', `/api/streams/${entry.id}`);
    message = error ?? '';
    if (error || selectedId !== entry.id) return;
    // Keep a selection where the deleted entry was, so Delete can be pressed
    // again.
    selectedId = streams[Math.min(index, streams.length - 1)]?.id ?? null;
    await tick();
    rowOf(selectedId)?.focus();
  }

  /**
   * Delete: a stream after asking (its address would be lost), a separator at
   * once.
   */
  function askRemove(entry: StreamEntry) {
    if (entry.kind === 'separator') void remove(entry);
    else confirmDelete = entry;
  }

  // --- Reordering by dragging ---
  /**
   * The browser's drag and drop, with our own data type (DRAG_TYPE), so a drag
   * that comes from elsewhere (a file) is not taken for one of ours. A STREAM
   * also carries STREAM_DRAG_TYPE: dropped on the Playlist, it is added there
   * (FileDropZone) - a separator is not. `dropAt` is where the dragged entry
   * would be inserted: 0 = before the first entry ... streams.length = after
   * the last.
   */
  const DRAG_TYPE = 'application/x-tweakable-stream-entry';
  let dragId: number | null = $state(null);
  let dropAt: number | null = $state(null);

  const isOurDrag = (e: DragEvent) => !!e.dataTransfer?.types.includes(DRAG_TYPE);

  function onDragStart(e: DragEvent, entry: StreamEntry) {
    if (!e.dataTransfer) return;
    e.dataTransfer.setData(DRAG_TYPE, String(entry.id));
    if (entry.kind === 'stream') e.dataTransfer.setData(STREAM_DRAG_TYPE, String(entry.id));
    // move: within this list; copy: onto the Playlist (a separator is only
    // moved).
    e.dataTransfer.effectAllowed = entry.kind === 'stream' ? 'copyMove' : 'move';
    dragId = entry.id;
    selectedId = entry.id;
  }

  function onDragOver(e: DragEvent) {
    if (!isOurDrag(e) || dragId == null) return;
    e.preventDefault(); // allows the drop
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    // Over an entry: before it in its upper half, after it in its lower half;
    // below the list: last.
    const li = (e.target as Element).closest<HTMLElement>('li[data-index]');
    if (!li) {
      dropAt = streams.length;
      return;
    }
    const r = li.getBoundingClientRect();
    const i = Number(li.dataset.index);
    dropAt = e.clientY < r.top + r.height / 2 ? i : i + 1;
  }

  function onDragLeave(e: DragEvent) {
    // Left the list itself (not just moved from one of its rows to another).
    if (!(e.currentTarget as Element).contains(e.relatedTarget as Node | null)) dropAt = null;
  }

  async function onDrop(e: DragEvent) {
    if (!isOurDrag(e) || dragId == null || dropAt == null) return;
    e.preventDefault();
    const from = streams.findIndex((s) => s.id === dragId);
    // Removing the entry first shifts the later positions up by one.
    const to = dropAt > from ? dropAt - 1 : dropAt;
    endDrag();
    if (from < 0 || to === from) return;
    const before = streams;
    const next = [...streams];
    next.splice(to, 0, ...next.splice(from, 1));
    streams = next; // shown at once...
    const error = await send('PUT', '/api/streams/order', { ids: next.map((s) => s.id) });
    if (error) {
      streams = before; // ...and put back if it could not be saved
      message = error;
    } else {
      message = '';
    }
  }

  function endDrag() {
    dragId = null;
    dropAt = null;
  }

  /**
   * --- A stream's image (its album art) ---
   */
  let fileInput: HTMLInputElement | undefined = $state();
  let imageFor: StreamEntry | null = null;

  function chooseImage(entry: StreamEntry) {
    imageFor = entry;
    if (!fileInput) return;
    fileInput.value = ''; // so picking the same file again still counts as a change
    fileInput.click();
  }

  async function onImagePicked() {
    const file = fileInput?.files?.[0];
    const entry = imageFor;
    imageFor = null;
    if (!file || !entry) return;
    let image: Blob;
    try {
      image = await shrinkImage(file);
    } catch {
      message = context.t(
        'This file is not an image.',
        "Ce fichier n'est pas une image.",
        'Diese Datei ist kein Bild.',
        'Este archivo no es una imagen.',
        'このファイルは画像ではありません。',
      );
      return;
    }
    message = (await send('PUT', `/api/streams/${entry.id}/image`, image)) ?? '';
    if (!message) playback.streamImageChanged(entry.id);
  }

  async function removeImage(entry: StreamEntry) {
    message = (await send('DELETE', `/api/streams/${entry.id}/image`)) ?? '';
    if (!message) playback.streamImageChanged(entry.id);
  }

  /**
   * --- Playing ---
   */
  async function play(entry: StreamEntry) {
    if (entry.kind !== 'stream') return;
    try {
      message = '';
      await playback.playStream(entry.id);
    } catch {
      message = context.t(
        'The stream could not be played.',
        "Le flux n'a pas pu être lu.",
        'Der Stream konnte nicht abgespielt werden.',
        'No se pudo reproducir la emisora.',
        'ストリームを再生できませんでした。',
      );
    }
  }

  async function addToPlaylist(entry: StreamEntry) {
    try {
      message = '';
      await playback.addStream(entry.id);
    } catch {
      message = context.t(
        'The stream could not be added to the playlist.',
        "Le flux n'a pas pu être ajouté à la liste de lecture.",
        'Der Stream konnte nicht zur Wiedergabeliste hinzugefügt werden.',
        'No se pudo añadir la emisora a la lista de reproducción.',
        'ストリームをプレイリストに追加できませんでした。',
      );
    }
  }

  const rowOf = (id: number | null) =>
    id == null ? null : listEl?.querySelector<HTMLElement>(`[data-id="${id}"]`);

  function onRowKey(e: KeyboardEvent, entry: StreamEntry) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void play(entry);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      askRemove(entry);
    }
  }

  /**
   * Open the stream's web site in the browser.
   */
  async function goToSite(entry: StreamEntry) {
    message = '';
    const opened = await window.tweakable?.openUrl?.(entry.site).catch(() => false);
    if (!opened) {
      message = context.t(
        'The site could not be opened in the browser.',
        "Le site n'a pas pu être ouvert dans le navigateur.",
        'Die Website konnte nicht im Browser geöffnet werden.',
        'No se pudo abrir el sitio en el navegador.',
        'ブラウザーでサイトを開けませんでした。',
      );
    }
  }

  /**
   * --- Menus: the header's "+" and the right-click on an entry ---
   */
  let menu: { x: number; y: number; label: string; items: MenuItem[] } | null = $state(null);

  /**
   * Opens the "+" menu under `anchor` (the header's button, in +page.svelte).
   */
  export function openAddMenu(anchor: HTMLElement) {
    const r = anchor.getBoundingClientRect();
    menu = {
      x: r.left,
      y: r.bottom + 4,
      label: context.t(
        'Add to the streams',
        'Ajouter aux flux',
        'Zu den Streams hinzufügen',
        'Añadir a las emisoras',
        'ストリームに追加',
      ),
      items: [
        {
          label: context.t('Stream…', 'Flux…', 'Stream…', 'Emisora…', 'ストリーム…'),
          onSelect: () => (dialog = { stream: null }),
        },
        {
          label: context.t('Separator', 'Séparateur', 'Trennlinie', 'Separador', '区切り'),
          onSelect: () => void addSeparator(),
        },
      ],
    };
  }

  function openRowMenu(e: MouseEvent, entry: StreamEntry) {
    e.preventDefault();
    selectedId = entry.id;
    const del = {
      label: context.t('Delete', 'Supprimer', 'Löschen', 'Eliminar', '削除'),
      danger: true,
      onSelect: () => askRemove(entry),
    };
    menu = {
      x: e.clientX,
      y: e.clientY,
      label:
        entry.kind === 'stream'
          ? entry.name
          : context.t('Separator', 'Séparateur', 'Trennlinie', 'Separador', '区切り'),
      items:
        entry.kind === 'separator'
          ? [del]
          : [
              {
                label: context.t('Play', 'Lire', 'Abspielen', 'Reproducir', '再生'),
                onSelect: () => void play(entry),
              },
              {
                label: context.t(
                  'Add to the playlist',
                  'Ajouter à la liste de lecture',
                  'Zur Wiedergabeliste hinzufügen',
                  'Añadir a la lista de reproducción',
                  'プレイリストに追加',
                ),
                onSelect: () => void addToPlaylist(entry),
              },
              ...(entry.site && window.tweakable?.openUrl
                ? [
                    {
                      label: context.t(
                        'Go to site',
                        'Aller sur le site',
                        'Website öffnen',
                        'Ir al sitio',
                        'サイトを開く',
                      ),
                      onSelect: () => void goToSite(entry),
                    },
                  ]
                : []),
              'separator',
              {
                label: context.t('Edit…', 'Modifier…', 'Bearbeiten…', 'Editar…', '編集…'),
                onSelect: () => (dialog = { stream: entry }),
              },
              {
                label: context.t(
                  'Set image…',
                  "Définir l'image…",
                  'Bild festlegen…',
                  'Elegir imagen…',
                  '画像を設定…',
                ),
                onSelect: () => chooseImage(entry),
              },
              ...(entry.imageVersion
                ? [
                    {
                      label: context.t(
                        'Remove image',
                        "Retirer l'image",
                        'Bild entfernen',
                        'Quitar imagen',
                        '画像を削除',
                      ),
                      onSelect: () => void removeImage(entry),
                    },
                  ]
                : []),
              'separator',
              {
                ...del,
                label: context.t('Delete…', 'Supprimer…', 'Löschen…', 'Eliminar…', '削除…'),
              },
            ],
    };
  }
</script>

<!-- The whole panel takes the drops, so an entry can also be dropped below the
     last one. -->
<div
  class="streams"
  role="region"
  aria-label={context.t('Streams', 'Flux', 'Streams', 'Emisoras', 'ストリーム')}
  ondragover={onDragOver}
  ondragleave={onDragLeave}
  ondrop={(e) => void onDrop(e)}
>
  {#if streams.length}
    <ul class="ui-list" bind:this={listEl}>
      {#each streams as entry, i (entry.id)}
        <li
          data-index={i}
          class:dragging={dragId === entry.id}
          class:ui-drop-before={dropAt === i}
          class:ui-drop-after={dropAt === streams.length && i === streams.length - 1}
        >
          {#if entry.kind === 'separator'}
            <button
              class="sep-row"
              type="button"
              draggable="true"
              ondragstart={(e) => onDragStart(e, entry)}
              ondragend={endDrag}
              data-id={entry.id}
              aria-current={selectedId === entry.id}
              aria-label={context.t('Separator', 'Séparateur', 'Trennlinie', 'Separador', '区切り')}
              onclick={() => (selectedId = entry.id)}
              onkeydown={(e) => onRowKey(e, entry)}
              oncontextmenu={(e) => openRowMenu(e, entry)}
            >
              <span class="sep-line"></span>
            </button>
          {:else}
            <button
              class="ui-row"
              type="button"
              draggable="true"
              ondragstart={(e) => onDragStart(e, entry)}
              ondragend={endDrag}
              data-id={entry.id}
              aria-current={selectedId === entry.id}
              onclick={() => (selectedId = entry.id)}
              ondblclick={() => void play(entry)}
              onkeydown={(e) => onRowKey(e, entry)}
              oncontextmenu={(e) => openRowMenu(e, entry)}
            >
              <span class="name" {@attach tips.on(() => entry.name, '.ui-row')}>{entry.name}</span>
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="empty">
      {context.t(
        'No streams yet. Click + to add one.',
        'Aucun flux pour le moment. Cliquez sur + pour en ajouter un.',
        'Noch keine Streams. Klicke auf +, um einen hinzuzufügen.',
        'Aún no hay emisoras. Haz clic en + para añadir una.',
        'ストリームはまだありません。+をクリックして追加してください。',
      )}
    </p>
  {/if}

  {#if message}
    <p class="error">{message}</p>
  {/if}
</div>

<!-- The file picker behind "Set image..." (opened from the menu). -->
<input
  class="file-input"
  type="file"
  accept="image/*"
  tabindex="-1"
  aria-hidden="true"
  bind:this={fileInput}
  onchange={() => void onImagePicked()}
/>

{#if menu}
  <ContextMenu
    x={menu.x}
    y={menu.y}
    items={menu.items}
    label={menu.label}
    onClose={() => (menu = null)}
  />
{/if}

{#if dialog}
  <StreamDialog stream={dialog.stream} onsave={saveStream} onclose={() => (dialog = null)} />
{/if}

{#if confirmDelete}
  {@const entry = confirmDelete}
  <ConfirmDialog
    title={context.t(
      'Delete the stream',
      'Supprimer le flux',
      'Stream löschen',
      'Eliminar la emisora',
      'ストリームを削除',
    )}
    message={context.t(
      `Delete "${entry.name}" from the streams? This cannot be undone.`,
      `Supprimer « ${entry.name} » des flux ? Cette action est irréversible.`,
      `„${entry.name}“ aus den Streams löschen? Das kann nicht rückgängig gemacht werden.`,
      `¿Eliminar “${entry.name}” de las emisoras? No se puede deshacer.`,
      `ストリームから「${entry.name}」を削除しますか？この操作は元に戻せません。`,
    )}
    confirmLabel={context.t('Delete', 'Supprimer', 'Löschen', 'Eliminar', '削除')}
    danger
    onconfirm={() => void remove(entry)}
    onclose={() => (confirmDelete = null)}
  />
{/if}

{#if tips.current}
  {@const tip = tips.current}
  {#key tip}
    <Tooltip text={tip.text} anchor={tip.anchor} row={tip.row} onclose={tips.close} />
  {/key}
{/if}

<style>
  /* Fills the panel, so a drop below the last entry counts (it goes last). */
  .streams {
    min-height: 100%;
  }
  /*
   * Some room after the last entry, so it doesn't sit flush against the panel's
   * bottom.
   */
  .streams > ul {
    padding-bottom: 12px;
  }

  /*
   * Dragging: the dragged entry fades; an accent line (ui.css .ui-drop-*) shows
   * where it lands.
   */
  li.dragging {
    opacity: 0.4;
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    /* Softer than --text in the dark theme (ui.css). */
    color: var(--name-text);
  }

  /*
   * A separator: a thick rounded line across the panel, between two groups of
   * streams. Selectable (a click, or a right-click) so it can be deleted.
   */
  .sep-row {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    width: 100%;
    height: 22px;
    padding: 0 10px;
    border: none;
    border-radius: var(--radius);
    background: transparent;
    cursor: default;
  }
  .sep-row:hover {
    background: var(--hover);
  }
  .sep-row[aria-current='true'] {
    background: color-mix(in srgb, var(--accent) 16%, transparent);
  }
  .sep-line {
    flex: 1;
    height: 3px;
    border-radius: 2px;
    background: var(--border-strong);
  }

  .file-input {
    display: none;
  }

  .empty,
  .error {
    margin: 0;
    padding: 10px;
    font-size: 0.85rem;
    color: var(--muted);
  }
  .error {
    color: var(--danger);
  }
</style>
