<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // ZoomControl.svelte - the "- / 100% / +" zoom cluster of the Playlist header
  // (the playlist's own zoom): zoom out, the level (a click goes back to 100%),
  // zoom in. Shown or hidden by Settings > Appearance > "Show zoom control",
  // like the titlebar's (Titlebar.svelte, the whole window); Ctrl/Cmd + wheel
  // works either way.
  //
  // Colors come from ui.css tokens; the host sets its height through --zc-h.
  //============================================================================

  import { getAppContext } from '$lib/common/context.svelte';

  interface Props {
    /**
     * The zoom level (1 = 100%).
     */
    value: number;
    min: number;
    max: number;
    onout: () => void;
    onin: () => void;
    onreset: () => void;
    /**
     * What it zooms, for the tooltips (e.g. "the playlist").
     */
    what: { en: string; fr: string };
  }
  const { value, min, max, onout, onin, onreset, what }: Props = $props();
  const context = getAppContext();

  const label = (en: string, fr: string) => context.t(`${en} ${what.en}`, `${fr} ${what.fr}`);
</script>

<div class="zc">
  <button
    class="zc-btn"
    type="button"
    aria-label={label('Zoom out', 'Zoom arrière sur')}
    title={label('Zoom out', 'Zoom arrière sur')}
    disabled={value <= min + 0.001}
    onclick={onout}>&minus;</button
  >
  <button
    class="zc-pct"
    type="button"
    aria-label={label('Reset the zoom of', 'Réinitialiser le zoom de')}
    title={label('Reset to 100% the zoom of', 'Remettre à 100 % le zoom de')}
    onclick={onreset}>{Math.round(value * 100)}%</button
  >
  <button
    class="zc-btn"
    type="button"
    aria-label={label('Zoom in', 'Zoom avant sur')}
    title={label('Zoom in', 'Zoom avant sur')}
    disabled={value >= max - 0.001}
    onclick={onin}>+</button
  >
</div>

<style>
  .zc {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  /* Each of the three parts has its own border + radius. */
  .zc-btn,
  .zc-pct {
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: var(--zc-h, 24px);
    padding: 0;
    background: transparent;
    color: var(--muted);
    border: 1px solid var(--border-strong);
    border-radius: 4px;
    font-family: inherit;
    line-height: 1;
    cursor: pointer;
  }
  .zc-btn {
    width: var(--zc-h, 24px);
    font-size: 16px;
  }
  .zc-pct {
    min-width: 44px;
    padding: 0 6px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .zc-btn:hover:not(:disabled),
  .zc-pct:hover:not(:disabled) {
    background: var(--hover);
    color: var(--text);
  }
  .zc-btn:disabled,
  .zc-pct:disabled {
    opacity: 0.35;
    cursor: default;
  }
</style>
