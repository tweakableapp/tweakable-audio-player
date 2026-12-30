<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // ItemInfoDialog.svelte - the playlist's "Info" (right-click): what is known
  // about an item.
  // A track: its file and audio format, then every tag in it, by kind (ID3v2.x,
  // ID3v1, Vorbis...).
  // An online stream: its name and address, and its web site when it has one
  // (a link: a click opens it in the browser). Read from
  // /api/playlist/<id>/info (itemInfo.ts).
  //
  // When the file has ID3 tags, "Remove ID3 tags" takes them off (DELETE
  // /api/playlist/<id>/id3, the file is rewritten), after a confirmation shown
  // in the dialog itself; the playlist then shows the track as its other tags -
  // or its file name - say, and the info is read again. The question and its
  // buttons come at the end of the dialog, which is scrolled there: with many
  // tags the dialog is taller than the window. The title and the "X" stay at
  // the top while the rest scrolls (Dialog.svelte); there is no Close button.
  //============================================================================

  import { tick } from 'svelte';
  import { getAppContext } from '$lib/common/context.svelte';
  import type { ItemInfo, PlaylistItem } from '$lib/common/playlist';
  import type { Playback } from './playback.svelte';
  import Dialog from './Dialog.svelte';

  interface Props {
    item: PlaylistItem;
    playback: Playback;
    onclose: () => void;
  }
  const { item, playback, onclose }: Props = $props();
  const context = getAppContext();

  let info: ItemInfo | null = $state(null);
  let error = $state('');
  let confirming = $state(false);
  let removing = $state(false);
  let actions: HTMLDivElement | undefined = $state();

  const url = (p: string) => `/api/playlist/${item.id}/${p}?lang=${context.getCurrentLang()}`;

  /**
   * The server's error message (SvelteKit's `{ message }`), else `fallback`.
   */
  async function failure(res: Response, fallback: string) {
    const body = await res.json().catch(() => null);
    return typeof body?.message === 'string' ? body.message : fallback;
  }

  async function load() {
    const noInfo = context.t(
      'No info available.',
      'Aucune info disponible.',
      'Keine Infos verfügbar.',
      'No hay información disponible.',
      '情報がありません。',
    );
    try {
      const res = await fetch(url('info'));
      if (!res.ok) {
        error = await failure(res, noInfo);
        return;
      }
      info = (await res.json()) as ItemInfo;
    } catch {
      error = noInfo;
    }
  }
  void load();

  /**
   * Open a row's link (a stream's site) in the browser.
   */
  async function openLink(link: string) {
    error = '';
    const opened = await window.tweakable?.openUrl?.(link).catch(() => false);
    if (!opened) {
      error = context.t(
        'The site could not be opened in the browser.',
        "Le site n'a pas pu être ouvert dans le navigateur.",
        'Die Website konnte nicht im Browser geöffnet werden.',
        'No se pudo abrir el sitio en el navegador.',
        'ブラウザーでサイトを開けませんでした。',
      );
    }
  }

  /**
   * Ask to confirm the removal, and scroll the dialog's body (what scrolls in
   * Dialog.svelte) to its end: the question takes room above the buttons,
   * which would push them out of sight.
   */
  async function askToRemoveId3() {
    confirming = true;
    await tick();
    const body = actions?.closest('[data-dialog-body]');
    body?.scrollTo({ top: body.scrollHeight });
  }

  async function removeId3() {
    confirming = false;
    removing = true;
    error = '';
    const notRemoved = context.t(
      'The tags could not be removed.',
      "Les tags n'ont pas pu être retirés.",
      'Die Tags konnten nicht entfernt werden.',
      'No se pudieron quitar las etiquetas.',
      'タグを削除できませんでした。',
    );
    try {
      const res = await fetch(url('id3'), { method: 'DELETE' });
      if (!res.ok) {
        error = await failure(res, notRemoved);
        return;
      }
      playback.items = (await res.json()) as PlaylistItem[];
      await load();
    } catch {
      error = notRemoved;
    } finally {
      removing = false;
    }
  }
</script>

<Dialog title={item.title} {onclose} width={620} closeButton>
  {#if info}
    <dl class="rows">
      {#each info.general as row, i (i)}
        {@const link = row.link}
        <dt>{row.label}</dt>
        <dd>
          {#if link && window.tweakable?.openUrl}
            <button class="ui-link" type="button" onclick={() => void openLink(link)}
              >{row.value}</button
            >
          {:else}
            {row.value}
          {/if}
        </dd>
      {/each}
    </dl>

    {#each info.tags as group (group.type)}
      <h3>
        {context.t(
          `Tags - ${group.type}`,
          `Tags - ${group.type}`,
          `Tags - ${group.type}`,
          `Etiquetas - ${group.type}`,
          `タグ（${group.type}）`,
        )}
      </h3>
      <dl class="rows">
        {#each group.rows as row, i (i)}
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        {/each}
      </dl>
    {:else}
      {#if item.kind === 'track'}
        <p class="note">
          {context.t(
            'No tags in this file.',
            'Aucun tag dans ce fichier.',
            'Keine Tags in dieser Datei.',
            'Este archivo no tiene etiquetas.',
            'このファイルにはタグがありません。',
          )}
        </p>
      {/if}
    {/each}
  {:else if !error}
    <p class="note">
      {context.t('Loading…', 'Chargement…', 'Wird geladen…', 'Cargando…', '読み込んでいます…')}
    </p>
  {/if}

  {#if error}
    <p class="note error">{error}</p>
  {/if}

  {#if confirming}
    <p class="confirm">
      {context.t(
        'Remove the ID3 tags from this file? The file is rewritten without them: this cannot be undone.',
        'Retirer les tags ID3 de ce fichier ? Le fichier est réécrit sans eux : cette action est irréversible.',
        'Die ID3-Tags aus dieser Datei entfernen? Die Datei wird ohne sie neu geschrieben: Das kann nicht rückgängig gemacht werden.',
        '¿Quitar las etiquetas ID3 de este archivo? El archivo se reescribe sin ellas: no se puede deshacer.',
        'このファイルからID3タグを削除しますか？ファイルはタグなしで書き直されるため、この操作は元に戻せません。',
      )}
    </p>
  {/if}

  {#if confirming || info?.removableId3}
    <div class="ui-actions" bind:this={actions}>
      {#if confirming}
        <button class="ui-btn" type="button" onclick={() => (confirming = false)}>
          {context.t('Cancel', 'Annuler', 'Abbrechen', 'Cancelar', 'キャンセル')}
        </button>
        <button class="ui-btn danger-solid" type="button" onclick={() => void removeId3()}>
          {context.t('Remove', 'Retirer', 'Entfernen', 'Quitar', '削除')}
        </button>
      {:else}
        <button
          class="ui-btn danger"
          type="button"
          disabled={removing}
          onclick={() => void askToRemoveId3()}
        >
          {removing
            ? context.t('Removing…', 'Retrait…', 'Wird entfernt…', 'Quitando…', '削除しています…')
            : context.t(
                'Remove ID3 tags',
                'Retirer les tags ID3',
                'ID3-Tags entfernen',
                'Quitar las etiquetas ID3',
                'ID3タグを削除',
              )}
        </button>
      {/if}
    </div>
  {/if}
</Dialog>

<style>
  /*
   * Label / value pairs, the labels in a narrow muted column; values wrap and
   * can be selected.
   */
  .rows {
    display: grid;
    grid-template-columns: minmax(110px, max-content) 1fr;
    gap: 5px 14px;
    margin: 0 0 14px;
    font-size: 0.84rem;
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
    user-select: text;
  }
  h3 {
    margin: 16px 0 8px;
    padding-top: 12px;
    border-top: 1px solid var(--border);
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--heading);
  }
  /*
   * A link value wraps like the others, from the start of its cell.
   */
  dd .ui-link {
    text-align: left;
    overflow-wrap: anywhere;
  }
  .note {
    margin: 0 0 14px;
    font-size: 0.85rem;
    color: var(--muted);
  }
  .error {
    color: var(--danger);
  }
  .confirm {
    margin: 4px 0 12px;
    font-size: 0.85rem;
    line-height: 1.45;
  }
</style>
