<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // ConfirmDialog.svelte - "Are you sure?" before something that can't be
  // undone: a message, a Cancel button and the action's button (red when
  // `danger`). Enter confirms, Escape cancels.
  //============================================================================

  import { getAppContext } from '$lib/common/context.svelte';
  import Dialog from './Dialog.svelte';

  interface Props {
    title: string;
    message: string;
    /**
     * The action button's label, e.g. "Delete".
     */
    confirmLabel: string;
    danger?: boolean;
    onconfirm: () => void;
    onclose: () => void;
  }
  const { title, message, confirmLabel, danger = false, onconfirm, onclose }: Props = $props();
  const context = getAppContext();

  let confirmBtn: HTMLButtonElement | undefined = $state();
  $effect(() => confirmBtn?.focus());
</script>

<Dialog {title} {onclose} width={420}>
  <p class="message">{message}</p>
  <div class="ui-actions">
    <button class="ui-btn" type="button" onclick={onclose}>
      {context.t('Cancel', 'Annuler', 'Abbrechen', 'Cancelar', 'キャンセル')}
    </button>
    <button
      class="ui-btn"
      class:primary={!danger}
      class:danger-solid={danger}
      type="button"
      bind:this={confirmBtn}
      onclick={() => {
        // Confirm BEFORE closing: closing usually clears what the dialog is
        // about (e.g. the stream to delete), which onconfirm still needs.
        onconfirm();
        onclose();
      }}
    >
      {confirmLabel}
    </button>
  </div>
</Dialog>

<style>
  .message {
    margin: 0 0 18px;
    font-size: 0.9rem;
    line-height: 1.45;
  }
</style>
