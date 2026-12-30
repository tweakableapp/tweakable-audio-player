<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // VolumeControl.svelte - the Player's volume: the mute button and the volume
  // slider, with its value ("70%") shown above the thumb while it changes.
  // `volume` (0-100) and `muted` are bound to the Player, which applies them to
  // its <audio> element; changing either here also saves them
  // (/api/settings/volume, once they settle), so the next launch starts at the
  // same level.
  //============================================================================

  import { onDestroy } from 'svelte';
  import { getAppContext } from '$lib/common/context.svelte';
  import Icon from './Icon.svelte';

  let { volume = $bindable(), muted = $bindable() }: { volume: number; muted: boolean } = $props();
  const context = getAppContext();

  /**
   * Save the volume once it settles (a drag fires many inputs).
   */
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      void fetch(`/api/settings/volume?lang=${context.getCurrentLang()}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ level: volume, muted }),
        keepalive: true,
      }).catch(() => {
        /* backend unreachable - the next change retries */
      });
    }, 300);
  }

  function toggleMute() {
    muted = !muted;
    save();
  }

  function onInput() {
    muted = false;
    save();
    // From the keyboard (or a click): shown for a moment; while dragging, until
    // released.
    showTip();
    if (!dragging) hideTip(1000);
  }

  /**
   * --- The tooltip: the value above the slider's thumb, while it changes ---
   */
  let tip = $state(false);
  let dragging = false;
  let tipTimer: ReturnType<typeof setTimeout> | undefined;

  function showTip() {
    clearTimeout(tipTimer);
    tip = true;
  }

  function hideTip(afterMs = 0) {
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => (tip = false), afterMs);
  }

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    dragging = true;
    showTip();
    // Released anywhere (the pointer may have left the slider while dragging).
    window.addEventListener(
      'pointerup',
      () => {
        dragging = false;
        hideTip(400);
      },
      { once: true },
    );
  }
  onDestroy(() => clearTimeout(tipTimer));
</script>

<div class="volume">
  <button
    class="ui-ctl"
    type="button"
    aria-label={muted
      ? context.t(
          'Unmute',
          'Réactiver le son',
          'Stummschaltung aufheben',
          'Activar sonido',
          'ミュート解除',
        )
      : context.t('Mute', 'Couper le son', 'Stummschalten', 'Silenciar', 'ミュート')}
    onclick={toggleMute}
  >
    <Icon name={muted || volume === 0 ? 'muted' : 'volume'} />
  </button>
  <span class="volume-slider" style:--vol={volume}>
    <input
      class="ui-range"
      type="range"
      min="0"
      max="100"
      bind:value={volume}
      oninput={onInput}
      onpointerdown={onPointerDown}
      style="--fill:{muted ? 0 : volume}%"
      aria-label={context.t('Volume', 'Volume', 'Lautstärke', 'Volumen', '音量')}
    />
    {#if tip}
      <span class="volume-tip" aria-hidden="true">{volume}%</span>
    {/if}
  </span>
</div>

<style>
  .volume {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .volume .ui-range {
    width: 110px;
  }
  /*
   * The tooltip, above the thumb: the thumb (12px, ui.css) travels from 6px to
   * (width - 6px) across the slider. The tooltip slides from left- to
   * right-aligned on it as the volume goes from 0 to 100 (centered at 50%), so
   * it never pokes out of the slider's ends.
   */
  .volume-slider {
    position: relative;
    display: inline-flex;
  }
  .volume-tip {
    position: absolute;
    bottom: calc(100% + 4px);
    left: calc(6px + (100% - 12px) * var(--vol) / 100);
    transform: translateX(calc(var(--vol) * -1%));
    padding: 2px 7px;
    border-radius: var(--radius);
    background: var(--surface);
    border: 1px solid var(--border-strong);
    box-shadow: var(--shadow);
    color: var(--text);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    pointer-events: none;
    z-index: 5;
  }
</style>
