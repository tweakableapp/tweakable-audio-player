<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // CoverViewer.svelte - the album art, maximized: a dimmed overlay showing the
  // cover as large as the window allows (aspect ratio kept). Opened by clicking
  // the art in the Player; a click anywhere or Escape closes it.
  //
  // Like the Settings modal, the overlay starts BELOW the app's 32px titlebar,
  // so the titlebar's drag region and window controls stay usable and never sit
  // on top of it.
  //============================================================================

  import { getAppContext } from '$lib/common/context.svelte';

  interface Props {
    src: string;
    /**
     * Accessible description of the image (title - artist).
     */
    label: string;
    onclose: () => void;
  }

  const { src, label, onclose }: Props = $props();
  const context = getAppContext();
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape') onclose();
  }}
/>

<!-- Escape (above) is the keyboard way to close; the click is a shortcut on top
     of it. -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<div
  class="scrim"
  role="dialog"
  aria-modal="true"
  aria-label={context.t('Album art', 'Pochette', 'Albumcover', 'Carátula', 'アルバムアート')}
  tabindex="-1"
  onclick={onclose}
>
  <img {src} alt={label} />
</div>

<style>
  .scrim {
    position: fixed;
    inset: 32px 0 0 0;
    z-index: 900;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: rgba(0, 0, 0, 0.82);
    cursor: zoom-out;
    animation: fade-in 0.12s ease-out;
  }
  img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    border-radius: var(--radius);
    box-shadow: 0 16px 50px rgba(0, 0, 0, 0.55);
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }
</style>
