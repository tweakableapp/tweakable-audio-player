<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // Dialog.svelte - the app's modal dialog: a dimmed backdrop and a centered
  // card with a title, holding whatever the caller puts in it (a form, a
  // question...). Escape closes it (onclose).
  // Every dialog of the app goes through this one, so they all look and behave
  // the same; the form pieces they use (.ui-field, .ui-actions...) are in
  // ui.css.
  //
  // Like the Settings modal, the backdrop starts BELOW the app's titlebar, so
  // the titlebar's drag region and window controls stay usable. A click outside
  // the card does NOT close it, so a stray click can't throw away what was
  // typed. `closeButton` adds an "X" at the top right.
  //
  // The title row (and its "X") stays at the top: only the body under it
  // scrolls when the content is taller than the window. That body carries
  // `data-dialog-body`, for a caller that scrolls it.
  //============================================================================

  import type { Snippet } from 'svelte';
  import { getAppContext } from '$lib/common/context.svelte';
  import Icon from './Icon.svelte';

  interface Props {
    title: string;
    onclose: () => void;
    children: Snippet;
    /**
     * The card's width in px (it shrinks with a narrow window).
     */
    width?: number;
    /**
     * Show an "X" button at the top right that closes the dialog.
     */
    closeButton?: boolean;
  }
  const { title, onclose, children, width = 460, closeButton = false }: Props = $props();
  const context = getAppContext();
  const uid = $props.id();
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onclose();
    }
  }}
/>

<div class="scrim">
  <div
    class="dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="{uid}-title"
    style="width: min({width}px, 100%)"
  >
    <div class="head">
      <h2 id="{uid}-title">{title}</h2>
      {#if closeButton}
        <button
          class="ui-icon-btn close"
          type="button"
          title={context.t('Close', 'Fermer', 'Schließen', 'Cerrar', '閉じる')}
          aria-label={context.t('Close', 'Fermer', 'Schließen', 'Cerrar', '閉じる')}
          onclick={onclose}
        >
          <Icon name="close" size={18} />
        </button>
      {/if}
    </div>
    <div class="body" data-dialog-body>
      {@render children()}
    </div>
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 32px 0 0 0;
    /*
     * Above the page and the cover viewer (900), below the Settings modal
     * (1000) and menus.
     */
    z-index: 950;
    display: grid;
    place-items: center;
    padding: 16px;
    background: rgba(0, 0, 0, 0.5);
    animation: fade-in 0.12s ease-out;
  }
  /*
   * A column: the title row, then the body, the only part that scrolls.
   */
  .dialog {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    max-height: 100%;
    overflow: hidden;
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--border-strong);
    border-radius: 10px;
    box-shadow: 0 16px 50px rgba(0, 0, 0, 0.45);
    font-family: system-ui, sans-serif;
    animation: pop-in 0.14s ease-out;
  }
  .head {
    flex: none;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 18px 20px 14px;
  }
  .body {
    min-height: 0;
    overflow: auto;
    padding: 0 20px 20px;
  }
  /* A long title wraps instead of pushing the "X" out of the card. */
  h2 {
    flex: 1 1 auto;
    min-width: 0;
    overflow-wrap: anywhere;
    margin: 0;
    font-size: 1.05rem;
    font-weight: 700;
    color: var(--heading);
  }
  .close {
    width: 26px;
    height: 26px;
    margin: -3px -6px 0 0;
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }
  @keyframes pop-in {
    from {
      opacity: 0;
      transform: scale(0.97);
    }
  }
</style>
