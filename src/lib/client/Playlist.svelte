<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // Playlist.svelte - the top-right panel: what will be played, in order,
  // stored in the app's database (see playback.svelte.ts and /api/playlist).
  //
  // - Drop audio files and/or folders on it: they are added at the end (a
  //   folder brings every audio file under it). The backend reads their tags
  //   (title, artist, album, duration).
  //   A stream dragged from the Streams list is added too. While dragging, an
  //   accent line shows exactly where it will land: before or after the row
  //   under the pointer, or at the end.
  // - Drag an item to move it - or, if it is selected with others, all the
  //   selected items together (the same line shows where); the new order is
  //   saved at once (shown first, put back if the save fails).
  // - Selecting works like a file manager: a click selects one item, Ctrl+click
  //   adds / takes off one, Shift+click selects a range, Ctrl+A all; Up / Down
  //   / Home / End move (with Shift: extend the range). A double-click (or
  //   Enter) plays an item; Delete removes the selected ones. A right-click
  //   opens a menu: Play, Info (ItemInfoDialog: the file / stream, its format
  //   and tags - and, for ID3 tags, "Remove ID3 tags"), Open folder (an audio
  //   file: shown in the OS file manager), Remove, Clear the playlist (after a
  //   ConfirmDialog).
  // - The item being played is marked (a slate-blue fill, a bar on its left,
  //   bold) and kept in view.
  // - Ctrl/Cmd + wheel over it zooms the list only (`zoom`, kept by the page
  //   with the layout): the wheel is caught here, before the root layout's
  //   whole-window zoom sees it. The zoom applies to the list's content, not to
  //   the scrollbar nor to the right-click menu.
  // - A slim strip over the list (no labels), outside the scroller so it
  //   stays in view, zoomed with the list. Its two handles resize the
  //   columns: the one between Title and Artist moves their split
  //   (`titleShare`, a fraction, so both follow the panel's width), the one
  //   left of Time sets its width (`timeW`, in px). A double-click on a handle
  //   puts the default back. The page keeps both with the layout. The strip
  //   opens only while the pointer is over the Playlist bar (`barHover`, from
  //   the page: not over its buttons nor just left of them) or the strip
  //   (opening 300 ms after) - never while the Recent playlists menu is open
  //   (`columnsOff`) -, or while a handle is
  //   dragged; it collapses 500 ms after that ends (CSS transition delays),
  //   taking no room.
  // - The "open files" button on the Playlist bar (+page.svelte, which calls
  //   openFilesMenu; Settings > Appearance can hide it) offers "Enqueue them"
  //   (added at the end) and "Play them" (they REPLACE the playlist and the
  //   first one plays at once), both through the system's file picker.
  // - Resting the pointer on a title or an artist name cut by an ellipsis
  //   (TOOLTIP_DELAY_MS) pops a tooltip (Tooltip.svelte) above the track -
  //   below it when there is no room - with the full text, wrapped on several
  //   lines when long. Each new title / artist waits the whole delay again
  //   (hoverTip.svelte.ts). The file's path (a stream's address) shows in the
  //   browser's own tooltip, over the number and the time.
  //============================================================================

  import { tick, untrack } from 'svelte';
  import { getAppContext } from '$lib/common/context.svelte';
  import { OPEN_FILES_ACCEPT, formatTime } from '$lib/common/audio';
  import type { PlaylistItem } from '$lib/common/playlist';
  import type { Playback } from './playback.svelte';
  import { FileDropZone, pathsOf } from './fileDrop.svelte';
  import ContextMenu, { type MenuItem } from './ContextMenu.svelte';
  import ItemInfoDialog from './ItemInfoDialog.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import Icon from './Icon.svelte';
  import Tooltip from './Tooltip.svelte';
  import { HoverTip } from './hoverTip.svelte';
  import { COLUMN_DEFAULTS, clampColumn, type PlaylistColumns } from './playlistColumns';

  interface Props {
    playback: Playback;
    /**
     * The list's own zoom (1 = 100%).
     */
    zoom?: number;
    /**
     * Ctrl/Cmd + wheel over the list: zoom in (1) or out (-1).
     */
    onzoom?: (direction: 1 | -1) => void;
    /**
     * The Title column's part of the room Title + Artist share (0..1).
     */
    titleShare?: number;
    /**
     * The Time column's width, in CSS px (before the zoom).
     */
    timeW?: number;
    /**
     * A handle of the header moved: the new size(s), already within limits.
     */
    oncolumns?: (sizes: Partial<PlaylistColumns>) => void;
    /**
     * The pointer is over the Playlist bar (the page's header above the list):
     * the column handles show.
     */
    barHover?: boolean;
    /**
     * A popup of the Playlist bar is open (the Recent playlists menu): the
     * column strip stays closed, hovered or not.
     */
    columnsOff?: boolean;
  }
  const {
    playback,
    zoom = 1,
    onzoom,
    titleShare = COLUMN_DEFAULTS.titleShare,
    timeW = COLUMN_DEFAULTS.timeW,
    oncolumns,
    barHover = false,
    columnsOff = false,
  }: Props = $props();
  const context = getAppContext();

  /**
   * The selected items (ids), and the one a Shift+click / Shift+arrow range
   * starts from.
   */
  let selectedIds: number[] = $state([]);
  let anchorId: number | null = $state(null);
  const selectedSet = $derived(new Set(selectedIds));
  let adding = $state(false);
  let message = $state('');
  let listEl: HTMLElement | undefined = $state();

  // --- Selecting ---
  /**
   * Select only `id` (it becomes where a range starts).
   */
  function selectOnly(id: number | null) {
    selectedIds = id == null ? [] : [id];
    anchorId = id;
  }

  /**
   * Select every item from the range start to `id`.
   */
  function selectRange(id: number) {
    const ids = playback.items.map((it) => it.id);
    const to = ids.indexOf(id);
    let from = anchorId == null ? -1 : ids.indexOf(anchorId);
    if (from < 0) {
      from = to;
      anchorId = id;
    }
    selectedIds = ids.slice(Math.min(from, to), Math.max(from, to) + 1);
  }

  function toggle(id: number) {
    selectedIds = selectedSet.has(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id];
    anchorId = id;
  }

  function onRowClick(e: MouseEvent, item: PlaylistItem) {
    if (e.shiftKey) selectRange(item.id);
    else if (e.ctrlKey || e.metaKey) toggle(item.id);
    else selectOnly(item.id);
  }

  /**
   * The selected ids, in playlist order.
   */
  const selectedInOrder = () =>
    playback.items.filter((it) => selectedSet.has(it.id)).map((it) => it.id);

  // Items that left the playlist (removed, cleared, replaced by a drop on the
  // player) leave the selection too.
  $effect(() => {
    const ids = new Set(playback.items.map((it) => it.id));
    const kept = selectedIds.filter((id) => ids.has(id));
    if (kept.length !== selectedIds.length) selectedIds = kept;
  });

  /**
   * --- Adding dropped files / folders / streams, where they are dropped ---
   */
  const zone = new FileDropZone(
    (files) => void add(files),
    (streamId) => void addStream(streamId),
  );

  /**
   * Where a drop would land: the index it would be inserted at (0 = first ...
   * items.length = at the end); null while nothing is dragged over. Shown as a
   * line (ui.css .ui-drop-before / -after).
   */
  let dropAt: number | null = $state(null);
  $effect(() => {
    if (!zone.active) dropAt = null;
  });

  /**
   * Where a drop at the pointer would land: over a row, before it in its upper
   * half, after it in its lower half; elsewhere (below the last row), at the
   * end.
   */
  function pointDropAt(e: DragEvent) {
    // Over the column header: at the top.
    if ((e.target as Element).closest('.cols')) {
      dropAt = 0;
      return;
    }
    const li = (e.target as Element).closest<HTMLElement>('li[data-index]');
    if (!li) {
      dropAt = playback.items.length;
      return;
    }
    const r = li.getBoundingClientRect();
    const i = Number(li.dataset.index);
    dropAt = e.clientY < r.top + r.height / 2 ? i : i + 1;
  }

  // --- Moving an item by dragging it ---
  /**
   * Our own drag data type, so it is never taken for a file or a stream (and
   * vice versa).
   */
  const ITEM_DRAG_TYPE = 'application/x-tweakable-playlist-item';
  /**
   * The items being dragged: the grabbed one, or all the selected ones if it is
   * one of them.
   */
  let dragIds: Set<number> = $state(new Set());
  const isItemDrag = (e: DragEvent) => !!e.dataTransfer?.types.includes(ITEM_DRAG_TYPE);

  function onItemDragStart(e: DragEvent, item: PlaylistItem) {
    closeTip();
    if (!e.dataTransfer) return;
    if (!selectedSet.has(item.id)) selectOnly(item.id);
    e.dataTransfer.setData(ITEM_DRAG_TYPE, String(item.id));
    e.dataTransfer.effectAllowed = 'move';
    dragIds = new Set(selectedIds);
  }

  function endItemDrag() {
    dragIds = new Set();
    dropAt = null;
  }

  async function moveDragged() {
    const moving = dragIds;
    const target = dropAt;
    endItemDrag();
    if (!moving.size || target == null) return;
    // The dragged items, kept in their order, go where the line was, between
    // the others.
    const ids = playback.items.map((it) => it.id);
    const stay = (id: number) => !moving.has(id);
    const next = [
      ...ids.slice(0, target).filter(stay),
      ...ids.filter((id) => moving.has(id)),
      ...ids.slice(target).filter(stay),
    ];
    if (next.every((id, i) => id === ids[i])) return;
    try {
      message = '';
      await playback.reorder(next);
    } catch {
      message = context.t(
        'The new order could not be saved.',
        "Le nouvel ordre n'a pas pu être enregistré.",
        'Die neue Reihenfolge konnte nicht gespeichert werden.',
        'No se pudo guardar el nuevo orden.',
        '新しい順序を保存できませんでした。',
      );
    }
  }

  /**
   * The drop zone's handlers (files, streams), plus moving an item - and, for
   * both, following the pointer to show where the drop would land.
   */
  const handlers = {
    ...zone.handlers,
    ondragover: (e: DragEvent) => {
      if (isItemDrag(e)) {
        e.preventDefault(); // allows the drop
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        pointDropAt(e);
        return;
      }
      zone.handlers.ondragover(e);
      if (e.defaultPrevented) pointDropAt(e); // something the zone takes
    },
    ondragleave: (e: DragEvent) => {
      zone.handlers.ondragleave(e);
      // Left the playlist itself (not just moved from one row to another): no
      // line.
      if (isItemDrag(e) && !(e.currentTarget as Element).contains(e.relatedTarget as Node | null)) {
        dropAt = null;
      }
    },
    ondrop: (e: DragEvent) => {
      if (isItemDrag(e)) {
        e.preventDefault();
        void moveDragged();
        return;
      }
      zone.handlers.ondrop(e);
    },
  };

  async function addStream(streamId: number) {
    const at = dropAt; // read now: the drop has just happened
    message = '';
    adding = true;
    try {
      await playback.addStream(streamId, at);
    } catch {
      message = context.t(
        'The stream could not be added.',
        "Le flux n'a pas pu être ajouté.",
        'Der Stream konnte nicht hinzugefügt werden.',
        'No se pudo añadir la emisora.',
        'ストリームを追加できませんでした。',
      );
    } finally {
      adding = false;
    }
  }

  const notAdded = $derived(
    context.t(
      'The files could not be added.',
      "Les fichiers n'ont pas pu être ajoutés.",
      'Die Dateien konnten nicht hinzugefügt werden.',
      'No se pudieron añadir los archivos.',
      'ファイルを追加できませんでした。',
    ),
  );

  async function add(files: File[]) {
    const at = dropAt; // read now: the drop has just happened
    const paths = pathsOf(files);
    message = '';
    if (!paths.length) return;
    adding = true;
    try {
      const added = await playback.add(paths, at);
      if (!added) {
        message = context.t(
          'No audio files in what was dropped.',
          'Aucun fichier audio dans ce qui a été déposé.',
          'Unter den abgelegten Dateien sind keine Audiodateien.',
          'No hay archivos de audio en lo que se soltó.',
          'ドロップされたものにオーディオファイルがありません。',
        );
      }
    } catch {
      message = notAdded;
    } finally {
      adding = false;
    }
  }

  // --- Adding files picked in the system's file picker ---
  /**
   * The menu of the Playlist bar's "open files" button, while open.
   */
  let filesMenu: { x: number; y: number } | null = $state(null);
  /**
   * What the files being picked are for: added at the end, or played.
   */
  let pickMode: 'enqueue' | 'play' = 'enqueue';
  let fileInput: HTMLInputElement | undefined = $state();

  /**
   * Open the "open files" menu under `anchor` (the Playlist bar's button).
   */
  export function openFilesMenu(anchor: HTMLElement) {
    const r = anchor.getBoundingClientRect();
    filesMenu = { x: r.left, y: r.bottom + 4 };
  }

  function pickFiles(mode: 'enqueue' | 'play') {
    if (!fileInput) return;
    pickMode = mode;
    fileInput.value = ''; // so picking the same files again still counts as a change
    fileInput.click();
  }

  async function onFilesPicked() {
    const paths = pathsOf([...(fileInput?.files ?? [])]);
    message = '';
    if (!paths.length) return;
    adding = true;
    try {
      // Play: the picked files replace the playlist and the first one plays
      // (none of them audio: the playlist stays as it was).
      const added = pickMode === 'play' ? await playback.replace(paths) : await playback.add(paths);
      if (!added) {
        message = context.t(
          'No audio files among the selected files.',
          'Aucun fichier audio parmi les fichiers choisis.',
          'Keine Audiodateien unter den ausgewählten Dateien.',
          'No hay archivos de audio entre los archivos seleccionados.',
          '選択したファイルにオーディオファイルがありません。',
        );
      }
    } catch {
      message = notAdded;
    } finally {
      adding = false;
    }
  }

  // --- Removing ---
  /**
   * Remove the selected items.
   */
  async function removeSelected() {
    const ids = selectedInOrder();
    if (!ids.length) return;
    const index = playback.items.findIndex((it) => it.id === ids[0]);
    try {
      await playback.remove(ids);
    } catch {
      message = context.t(
        'The selection could not be removed.',
        "La sélection n'a pas pu être retirée.",
        'Die Auswahl konnte nicht entfernt werden.',
        'No se pudo quitar la selección.',
        '選択した項目を削除できませんでした。',
      );
      return;
    }
    // Select the item now where the first removed one was, so Delete can be
    // pressed again.
    const next = playback.items[Math.min(index, playback.items.length - 1)];
    selectOnly(next?.id ?? null);
    await tick();
    focusRow(anchorId);
  }

  async function clearAll() {
    try {
      await playback.clear();
      selectOnly(null);
    } catch {
      message = context.t(
        'The playlist could not be cleared.',
        "La liste n'a pas pu être vidée.",
        'Die Wiedergabeliste konnte nicht geleert werden.',
        'No se pudo vaciar la lista de reproducción.',
        'プレイリストをクリアできませんでした。',
      );
    }
  }

  const rowOf = (id: number | null) =>
    id == null ? null : listEl?.querySelector<HTMLElement>(`[data-id="${id}"]`);
  const focusRow = (id: number | null) => rowOf(id)?.focus();

  function onRowKey(e: KeyboardEvent, item: PlaylistItem) {
    const items = playback.items;
    const i = items.findIndex((it) => it.id === item.id);
    const moveTo: Record<string, number> = {
      ArrowUp: i - 1,
      ArrowDown: i + 1,
      Home: 0,
      End: items.length - 1,
    };
    if (e.key === 'Enter') {
      e.preventDefault();
      playback.play(item);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      if (!selectedSet.has(item.id)) selectOnly(item.id);
      void removeSelected();
    } else if (e.key === 'a' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      selectedIds = items.map((it) => it.id);
    } else if (e.key in moveTo) {
      e.preventDefault();
      const target = items[Math.max(0, Math.min(items.length - 1, moveTo[e.key]))];
      if (!target) return;
      if (e.shiftKey) selectRange(target.id);
      else selectOnly(target.id);
      focusRow(target.id);
      rowOf(target.id)?.scrollIntoView({ block: 'nearest' });
    }
  }

  // Keep the item being played vertically centered (e.g. when the player moves
  // on to the next one); the scroller's bottom spacer makes that possible down
  // to the last item.
  $effect(() => {
    const id = playback.currentId;
    void tick().then(() => rowOf(id)?.scrollIntoView({ block: 'center' }));
  });

  /**
   * --- Its own zoom: Ctrl/Cmd + wheel, caught before the window-wide zoom
   *     (+layout.svelte)
   */
  let rootEl: HTMLElement | undefined = $state();
  $effect(() => {
    const el = rootEl;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault(); // not Chromium's own zoom
      e.stopPropagation(); // nor the whole window's
      closeTip();
      if (e.deltaY) onzoom?.(e.deltaY < 0 ? 1 : -1);
    };
    // Not passive, so preventDefault works; capture, so it runs before anything
    // inside.
    el.addEventListener('wheel', onWheel, { passive: false, capture: true });
    return () => el.removeEventListener('wheel', onWheel, { capture: true });
  });

  /**
   * --- Resizing the columns (the header's handles) ---
   */
  let scrollerEl: HTMLElement | undefined = $state();
  /**
   * The width of the scroller's vertical scrollbar (0 when there is none), so
   * the header leaves the same room on its right and its columns stay over the
   * rows'.
   */
  let scrollbarW = $state(0);
  $effect(() => {
    const el = scrollerEl;
    if (!el) return;
    const measure = () => (scrollbarW = el.offsetWidth - el.clientWidth);
    // The content box shrinks when a scrollbar appears: that fires it too.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  });

  let titleHeadEl: HTMLElement | undefined = $state();
  let artistHeadEl: HTMLElement | undefined = $state();
  let timeHeadEl: HTMLElement | undefined = $state();

  /**
   * The handle being dragged (it stays in the accent color, even when the
   * pointer leaves it), or null.
   */
  let draggingHandle: 'split' | 'time' | null = $state(null);
  /**
   * The handles' tooltip.
   */
  const handleTip = $derived(
    context.t(
      'Drag to resize, double-click to reset',
      'Glissez pour redimensionner, double-cliquez pour rétablir',
      'Ziehen zum Ändern der Größe, Doppelklick zum Zurücksetzen',
      'Arrastra para cambiar el tamaño, doble clic para restablecer',
      'ドラッグでサイズ変更、ダブルクリックでリセット',
    ),
  );

  /**
   * Follow a pointer drag on a handle: `move` gets how far the pointer went
   * from where it was pressed (in viewport px).
   */
  function dragHandle(e: PointerEvent, which: 'split' | 'time', move: (dx: number) => void) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    const startX = e.clientX;
    el.setPointerCapture(e.pointerId);
    draggingHandle = which;
    const onMove = (ev: PointerEvent) => move(ev.clientX - startX);
    const onUp = () => {
      draggingHandle = null;
      el.releasePointerCapture(e.pointerId);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  }

  /**
   * The handle between Title and Artist: moves their split. Measured on the
   * rendered header cells, so the zoom (of the list, of the window) cancels
   * out.
   */
  function onSplitHandle(e: PointerEvent) {
    const title = titleHeadEl?.getBoundingClientRect().width ?? 0;
    const total = title + (artistHeadEl?.getBoundingClientRect().width ?? 0);
    if (!total) return;
    const start = title / total;
    dragHandle(e, 'split', (dx) =>
      oncolumns?.({ titleShare: clampColumn(start + dx / total, 'titleShare') }),
    );
  }

  /**
   * The handle left of Time: dragging left widens it. Its rendered width over
   * its CSS width gives the zoom to undo.
   */
  function onTimeHandle(e: PointerEvent) {
    const rendered = timeHeadEl?.getBoundingClientRect().width ?? 0;
    const scale = rendered && timeW ? rendered / timeW : 1;
    const start = timeW;
    dragHandle(e, 'time', (dx) => oncolumns?.({ timeW: clampColumn(start - dx / scale, 'timeW') }));
  }

  /**
   * --- The title / artist tooltip ---
   */
  /**
   * The tooltip shown (or about to show): see hoverTip.svelte.ts.
   */
  const tips = new HoverTip();
  const closeTip = tips.close;

  /**
   * The title / artist cell of a row the event happened in, or null.
   */
  const tipCellOf = (e: PointerEvent) =>
    (e.target as Element).closest<HTMLElement>('.ui-row .title, .ui-row .artist');

  /**
   * The pointer came over a title / artist cell (one handler for the whole
   * list): its tooltip shows after the delay, above the whole row.
   */
  function onTipOver(e: PointerEvent) {
    const anchor = tipCellOf(e);
    if (!anchor) return;
    const row = anchor.closest<HTMLElement>('.ui-row') ?? anchor;
    tips.wait(e, anchor, anchor.textContent.trim(), row);
  }

  /**
   * The main button released on a title / artist cell (a click on a row): the
   * press closed its tooltip; it shows again after the delay if the pointer
   * rests there. Not after a right click: its menu opens instead.
   */
  function onTipUp(e: PointerEvent) {
    if (e.button === 0) onTipOver(e);
  }

  /**
   * The pointer left a title / artist cell.
   */
  function onTipOut(e: PointerEvent) {
    const cell = tipCellOf(e);
    if (cell && !cell.contains(e.relatedTarget as Node | null)) tips.leave();
  }

  // The playlist changed (rows added, moved, removed): what the tooltip
  // points at may have moved or gone; it shows again after the delay if the
  // pointer still rests on the same cell.
  $effect(() => {
    void playback.items;
    untrack(tips.refresh);
  });

  /**
   * --- Right-click menu ---
   */
  let menu: { x: number; y: number; item: PlaylistItem } | null = $state(null);

  function openMenu(e: MouseEvent, item: PlaylistItem) {
    e.preventDefault();
    // On a selected item, the selection is kept (Remove acts on all of it);
    // elsewhere, that item alone becomes the selection.
    if (!selectedSet.has(item.id)) selectOnly(item.id);
    menu = { x: e.clientX, y: e.clientY, item };
  }

  /**
   * A right-click on the playlist's empty space (not on a track) sends a
   * shooting star across the aurora and makes five stars sparkle (Aurora.svelte
   * listens for the event; nothing happens when the aurora is off).
   */
  function onBackgroundMenu(e: MouseEvent) {
    if ((e.target as Element).closest('.ui-row')) return;
    e.preventDefault();
    window.dispatchEvent(new CustomEvent('tweakable:shooting-star'));
  }

  /**
   * Show an audio file in the OS file manager (its folder, the file selected).
   */
  async function openFolder(item: PlaylistItem) {
    message = '';
    const shown = await window.tweakable?.showItemInFolder?.(item.source).catch(() => false);
    if (!shown) {
      message = context.t(
        'This file could not be found (moved or deleted?).',
        'Ce fichier est introuvable (déplacé ou supprimé ?).',
        'Diese Datei wurde nicht gefunden (verschoben oder gelöscht?).',
        'No se encontró este archivo (¿se movió o se eliminó?).',
        'このファイルが見つかりませんでした（移動または削除された可能性があります）。',
      );
    }
  }

  /**
   * The item whose Info dialog is open, or null.
   */
  let infoItem: PlaylistItem | null = $state(null);

  /**
   * True while "Clear the playlist" waits for its confirmation.
   */
  let confirmClear = $state(false);
  const clearLabel = $derived(
    context.t(
      'Clear the playlist',
      'Vider la liste de lecture',
      'Wiedergabeliste leeren',
      'Vaciar la lista de reproducción',
      'プレイリストをクリア',
    ),
  );

  const menuItems = (item: PlaylistItem): MenuItem[] => [
    {
      label: context.t('Play', 'Lire', 'Abspielen', 'Reproducir', '再生'),
      onSelect: () => playback.play(item),
    },
    {
      label: context.t('Info', 'Infos', 'Info', 'Información', '情報'),
      onSelect: () => (infoItem = item),
    },
    ...(item.kind === 'track' && window.tweakable?.showItemInFolder
      ? [
          {
            label: context.t(
              'Open folder',
              'Ouvrir le dossier',
              'Ordner öffnen',
              'Abrir carpeta',
              'フォルダーを開く',
            ),
            onSelect: () => void openFolder(item),
          },
        ]
      : []),
    {
      label:
        selectedIds.length > 1
          ? context.t(
              `Remove the ${selectedIds.length} selected items`,
              `Retirer les ${selectedIds.length} éléments sélectionnés`,
              `Die ${selectedIds.length} ausgewählten Elemente entfernen`,
              `Quitar los ${selectedIds.length} elementos seleccionados`,
              `選択した${selectedIds.length}個の項目を削除`,
            )
          : context.t(
              'Remove from the playlist',
              'Retirer de la liste',
              'Aus der Wiedergabeliste entfernen',
              'Quitar de la lista de reproducción',
              'プレイリストから削除',
            ),
      onSelect: () => void removeSelected(),
    },
    'separator',
    {
      label: clearLabel,
      danger: true,
      onSelect: () => (confirmClear = true),
    },
  ];
</script>

<div
  class="playlist ui-drop-zone"
  bind:this={rootEl}
  class:dragging={zone.active}
  role="region"
  aria-label={context.t(
    'Playlist',
    'Liste de lecture',
    'Wiedergabeliste',
    'Lista de reproducción',
    'プレイリスト',
  )}
  {...handlers}
  oncontextmenu={onBackgroundMenu}
>
  {#if playback.items.length}
    <div
      class="cols-bar"
      class:shown={(barHover && !columnsOff) || draggingHandle}
      class:off={columnsOff && !draggingHandle}
      style:padding-right="{8 + scrollbarW}px"
    >
      <div
        class="cols"
        style:zoom
        style:--num-digits={String(playback.items.length).length}
        style:--title-grow={titleShare}
        style:--artist-grow={1 - titleShare}
        style:--time-w="{timeW}px"
      >
        <span class="num"></span>
        <span class="title" bind:this={titleHeadEl}>
          <span
            class="col-handle split"
            class:dragging={draggingHandle === 'split'}
            role="separator"
            aria-orientation="vertical"
            aria-label={context.t(
              'Resize the Title and Artist columns',
              'Redimensionner les colonnes Titre et Artiste',
              'Breite der Spalten „Titel“ und „Interpret“ ändern',
              'Cambiar el tamaño de las columnas Título y Artista',
              'タイトルとアーティストの列のサイズを変更',
            )}
            title={handleTip}
            onpointerdown={onSplitHandle}
            ondblclick={() => oncolumns?.({ titleShare: COLUMN_DEFAULTS.titleShare })}
          >
            <Icon name="column-divider" size={16} />
          </span>
        </span>
        <span class="artist" bind:this={artistHeadEl}></span>
        <span class="time" bind:this={timeHeadEl}>
          <span
            class="col-handle before-time"
            class:dragging={draggingHandle === 'time'}
            role="separator"
            aria-orientation="vertical"
            aria-label={context.t(
              'Resize the Time column',
              'Redimensionner la colonne Durée',
              'Breite der Zeitspalte ändern',
              'Cambiar el tamaño de la columna de duración',
              '時間の列のサイズを変更',
            )}
            title={handleTip}
            onpointerdown={onTimeHandle}
            ondblclick={() => oncolumns?.({ timeW: COLUMN_DEFAULTS.timeW })}
          >
            <Icon name="column-divider" size={16} />
          </span>
        </span>
      </div>
    </div>
  {/if}
  <!-- A scroll stops a tooltip about to show: the pointer is no longer
       resting on that text. -->
  <div
    class="scroller"
    class:with-cols={playback.items.length > 0}
    bind:this={scrollerEl}
    onscroll={closeTip}
  >
    <div class="zoomed" style:zoom>
      {#if playback.items.length}
        <ol
          class="ui-list"
          style:--num-digits={String(playback.items.length).length}
          style:--title-grow={titleShare}
          style:--artist-grow={1 - titleShare}
          style:--time-w="{timeW}px"
          bind:this={listEl}
          onpointerover={onTipOver}
          onpointerout={onTipOut}
          onpointerdown={closeTip}
          onpointerup={onTipUp}
        >
          {#each playback.items as item, i (item.id)}
            {@const playing = playback.currentId === item.id}
            <li
              data-index={i}
              class:dragging={dragIds.has(item.id)}
              class:ui-drop-before={dropAt === i}
              class:ui-drop-after={dropAt === playback.items.length &&
                i === playback.items.length - 1}
            >
              <button
                class="ui-row"
                class:playing
                type="button"
                draggable="true"
                ondragstart={(e) => onItemDragStart(e, item)}
                ondragend={endItemDrag}
                data-id={item.id}
                aria-current={selectedSet.has(item.id)}
                onclick={(e) => onRowClick(e, item)}
                ondblclick={() => playback.play(item)}
                onkeydown={(e) => onRowKey(e, item)}
                oncontextmenu={(e) => openMenu(e, item)}
              >
                <span class="num" title={item.source}>{i + 1}.</span>
                <span class="title">{item.title}</span>
                <span class="artist"
                  >{item.kind === 'stream'
                    ? context.t(
                        'Online stream',
                        'Flux en ligne',
                        'Online-Stream',
                        'Emisora en línea',
                        'オンラインストリーム',
                      )
                    : item.artist}</span
                >
                <!-- A stream has no duration: an empty column, so the columns
                     stay aligned with the files'. -->
                <span class="time" title={item.source}
                  >{item.kind === 'stream' ? '' : formatTime(item.duration)}</span
                >
              </button>
            </li>
          {/each}
        </ol>
      {:else if !adding}
        <p class="empty">
          {context.t(
            'Drop audio files or folders here to add them to the playlist.',
            'Déposez des fichiers audio ou des dossiers ici pour les ajouter à la liste de lecture.',
            'Lege Audiodateien oder Ordner hier ab, um sie zur Wiedergabeliste hinzuzufügen.',
            'Suelta aquí archivos de audio o carpetas para añadirlos a la lista de reproducción.',
            'オーディオファイルまたはフォルダーをここにドロップすると、プレイリストに追加されます。',
          )}
        </p>
      {/if}

      {#if adding}
        <p class="status">
          {context.t('Adding…', 'Ajout…', 'Wird hinzugefügt…', 'Añadiendo…', '追加しています…')}
        </p>
      {:else if message}
        <p class="status error">{message}</p>
      {/if}
    </div>
  </div>

  <!-- Over an empty playlist, a "Drop to add" label; over a list, the line
       between rows says it. -->
  {#if zone.active && !playback.items.length}
    <div class="ui-drop-hint" aria-hidden="true">
      {context.t(
        'Drop to add to the playlist',
        'Déposez pour ajouter à la liste',
        'Ablegen, um zur Wiedergabeliste hinzuzufügen',
        'Suelta para añadir a la lista de reproducción',
        'ドロップしてプレイリストに追加',
      )}
    </div>
  {/if}
</div>

{#if tips.current}
  {@const tip = tips.current}
  {#key tip}
    <Tooltip text={tip.text} anchor={tip.anchor} row={tip.row} scale={zoom} onclose={closeTip} />
  {/key}
{/if}

{#if menu}
  <ContextMenu
    x={menu.x}
    y={menu.y}
    items={menuItems(menu.item)}
    label={menu.item.title}
    onClose={() => (menu = null)}
  />
{/if}

{#if filesMenu}
  <ContextMenu
    x={filesMenu.x}
    y={filesMenu.y}
    items={[
      {
        label: context.t(
          'Enqueue them',
          'Les ajouter',
          'Einreihen',
          'Añadirlos a la cola',
          'キューに追加',
        ),
        onSelect: () => pickFiles('enqueue'),
      },
      {
        label: context.t('Play them', 'Les lire', 'Abspielen', 'Reproducirlos', '再生'),
        onSelect: () => pickFiles('play'),
      },
    ]}
    label={context.t(
      'Open files',
      'Ouvrir des fichiers',
      'Dateien öffnen',
      'Abrir archivos',
      'ファイルを開く',
    )}
    onClose={() => (filesMenu = null)}
  />
{/if}

<!-- The file picker behind the "open files" menu. -->
<input
  class="file-input"
  type="file"
  multiple
  accept={OPEN_FILES_ACCEPT}
  tabindex="-1"
  aria-hidden="true"
  bind:this={fileInput}
  onchange={() => void onFilesPicked()}
/>

{#if infoItem}
  <ItemInfoDialog item={infoItem} {playback} onclose={() => (infoItem = null)} />
{/if}

{#if confirmClear}
  <ConfirmDialog
    title={clearLabel}
    message={context.t(
      'Remove every item from the playlist? Your files stay where they are.',
      'Retirer tous les éléments de la liste ? Vos fichiers restent où ils sont.',
      'Alle Elemente aus der Wiedergabeliste entfernen? Deine Dateien bleiben, wo sie sind.',
      '¿Quitar todos los elementos de la lista de reproducción? Tus archivos se quedan donde están.',
      'プレイリストからすべての項目を削除しますか？ファイル自体はそのまま残ります。',
    )}
    confirmLabel={context.t('Clear', 'Vider', 'Leeren', 'Vaciar', 'クリア')}
    danger
    onconfirm={() => void clearAll()}
    onclose={() => (confirmClear = false)}
  />
{/if}

<style>
  .file-input {
    display: none;
  }
  /*
   * Fills the panel, so a drop anywhere in it (also below the last item)
   * counts. The list scrolls INSIDE it, so the drop frame and label always
   * cover the visible panel, however long the list.
   */
  .playlist {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  .scroller {
    box-sizing: border-box;
    flex: 1;
    min-height: 0;
    overflow: auto;
    /*
     * Narrow on the left: just room for the playing bar, standing outside its
     * row.
     */
    padding: 8px 8px 8px 9px;
    /*
     * A size container, so the spacer below can be half of its visible height.
     */
    container-type: size;
  }
  /*
   * Under the columns strip: its 4px top padding + this one = the usual 8px
   * above the first row while the strip is collapsed.
   */
  .scroller.with-cols {
    padding-top: 4px;
  }

  /*
   * The columns strip: only the two handles, no labels. The same left / right
   * edges as the rows (the scroller's padding, plus its scrollbar's width on
   * the right - set inline), its empty cells laid out like a row's.
   */
  .cols-bar {
    flex: none;
    padding: 4px 8px 0 9px;
  }
  /*
   * The strip opens while the pointer is over it or the Playlist bar (.shown,
   * also while a handle is dragged): 300 ms after, so a pointer just crossing
   * the bar (e.g. on its way to the titlebar) does not open it; it collapses
   * 500 ms after the pointer left (height 0 - only its 4px top padding stays,
   * so the list sits where it would without it). The handles fade with it.
   */
  .cols {
    height: 0;
    overflow: hidden;
    transition: height 0.15s ease 0.5s;
  }
  .cols-bar .col-handle {
    opacity: 0;
    transition:
      opacity 0.15s ease 0.5s,
      color 0.12s ease;
  }
  .cols-bar:hover .cols,
  .cols-bar.shown .cols {
    height: 16px;
    transition-delay: 0.3s;
  }
  .cols-bar:hover .col-handle,
  .cols-bar.shown .col-handle {
    opacity: 1;
    transition-delay: 0.3s, 0s;
  }
  /*
   * A popup of the Playlist bar is open: closed even under the pointer (it
   * collapses at once).
   */
  .cols-bar.off .cols {
    height: 0;
    transition-delay: 0s;
  }
  .cols-bar.off .col-handle {
    opacity: 0;
    transition-delay: 0s;
  }
  .cols {
    display: flex;
    gap: 10px;
    padding-right: 10px;
    /*
     * The rows' font size, so the number column (in ch) is as wide as theirs.
     */
    font-size: 0.86rem;
    user-select: none;
  }
  .cols .title,
  .cols .artist,
  .cols .time {
    position: relative;
    overflow: visible;
  }
  /*
   * A handle: a 14px hit strip centered on the gap between two columns,
   * showing the column-divider icon (three dots, Icon.svelte), muted, in the
   * accent color on hover / while dragged. Between Title and Artist the
   * gap is 22px (the row's 10px + Artist's margin), 10px before Time.
   */
  .col-handle {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 14px;
    display: grid;
    place-items: center;
    color: var(--muted);
    cursor: ew-resize;
    touch-action: none;
  }
  .col-handle.split {
    right: -18px;
  }
  .col-handle.before-time {
    left: -12px;
  }
  .col-handle:hover,
  .col-handle.dragging {
    color: var(--accent);
  }
  /*
   * Room below the list (half the visible height), so even the last item can be
   * scrolled to the middle when it plays. Outside the zoomed content, so it
   * does not scale with the zoom.
   */
  .scroller:has(.ui-list)::after {
    content: '';
    display: block;
    height: 50cqh;
  }

  /*
   * Compact rows (less vertical padding than the shared row) and a tight left
   * edge, with the number column only as wide as the longest number + its
   * period (--num-digits, set on the list).
   */
  .ui-row {
    padding-top: 3px;
    padding-bottom: 3px;
    padding-left: 0;
  }
  /*
   * No focus ring on a row: the selection highlight already shows where the
   * keyboard is.
   */
  .ui-row:focus,
  .ui-row:focus-visible {
    outline: none;
  }
  .num {
    flex: 0 0 calc((var(--num-digits, 2) + 1) * 1ch);
    /*
     * Pull the title closer to its number (the row's 10px gap stays between the
     * other columns).
     */
    margin-right: -5px;
    display: inline-flex;
    justify-content: flex-end;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  /*
   * Title and Artist share the room left by the others, split by
   * --title-grow / --artist-grow (set on the list and the header).
   */
  .title,
  .artist {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title {
    flex: var(--title-grow, 0.5) 1 0;
    color: var(--name-text);
  }
  /*
   * A margin (not a padding), so the two columns' widths stay exactly their
   * split of the free room (what the split handle measures).
   */
  .artist {
    flex: var(--artist-grow, 0.5) 1 0;
    margin-left: 12px;
    color: var(--muted);
  }
  .time {
    flex: 0 0 var(--time-w, 60px);
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: right;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }

  /*
   * The items being dragged fade (the line, ui.css .ui-drop-*, shows where it
   * will land).
   */
  li.dragging {
    opacity: 0.4;
  }

  /*
   * The item being played: a slate-blue row (--playing-bg: stronger than a
   * selected one, and kept when selected or hovered), a full-height bar in the
   * text color standing just outside its left edge, and its number + title in
   * bold.
   */
  .ui-row.playing {
    position: relative;
  }
  .ui-row.playing,
  .ui-row.playing:hover,
  .ui-row.playing[aria-current='true'] {
    background: var(--playing-bg);
  }
  .ui-row.playing::before {
    content: '';
    position: absolute;
    left: -7px;
    top: 0;
    bottom: 0;
    width: 3px;
    border-radius: 2px;
    background: var(--text);
    opacity: 0.85;
  }
  .ui-row.playing .num,
  .ui-row.playing .title {
    font-weight: 700;
  }

  .empty,
  .status {
    margin: 0;
    padding: 12px 10px;
    font-size: 0.85rem;
    color: var(--muted);
  }
  .error {
    color: var(--danger);
  }
</style>
