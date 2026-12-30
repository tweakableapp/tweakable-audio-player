<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts" module>
  export type PlayStateKind = 'playing' | 'paused' | 'loading' | 'stopped';
</script>

<script lang="ts">
  //============================================================================
  // PlayState.svelte - the Player's state, on the right of the title: "Playing"
  // (with small animated level bars), "Paused", "Loading…" (a shimmer
  // sweeping across the word) or "Stopped". The Player decides which (see
  // `playState` there): "Playing" only once sound really comes out,
  // "Loading…" while a track starts or a stream connects / buffers.
  //============================================================================

  import { getAppContext } from '$lib/common/context.svelte';

  const { state }: { state: PlayStateKind } = $props();
  const context = getAppContext();
</script>

{#if state === 'playing'}
  <span class="state">
    <span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
    {context.t('Playing', 'Lecture', 'Wiedergabe', 'Reproduciendo', '再生中')}
  </span>
{:else if state === 'paused'}
  <span class="state">{context.t('Paused', 'En pause', 'Pausiert', 'En pausa', '一時停止中')}</span>
{:else if state === 'loading'}
  <span class="state loading">
    <span class="wave">
      {context.t('Loading…', 'Chargement…', 'Lädt…', 'Cargando…', '読み込み中…')}
    </span>
  </span>
{:else}
  <span class="state">{context.t('Stopped', 'Arrêté', 'Gestoppt', 'Detenido', '停止中')}</span>
{/if}

<style>
  .state {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 0.9rem;
    color: var(--muted);
  }
  /* "Playing"'s small level bars, rising and falling out of step. */
  .eq {
    display: inline-flex;
    align-items: flex-end;
    gap: 2px;
    height: 12px;
  }
  .eq i {
    width: 2px;
    height: 100%;
    border-radius: 1px;
    background: currentColor;
    transform-origin: bottom;
    animation: eq 0.9s ease-in-out infinite alternate;
  }
  .eq i:nth-child(1) {
    animation-delay: -0.6s;
  }
  .eq i:nth-child(2) {
    animation-duration: 0.7s;
    animation-delay: -0.2s;
  }
  .eq i:nth-child(3) {
    animation-duration: 1.1s;
    animation-delay: -0.9s;
  }
  .eq i:nth-child(4) {
    animation-duration: 0.8s;
    animation-delay: -0.4s;
  }
  @keyframes eq {
    from {
      transform: scaleY(0.25);
    }
    to {
      transform: scaleY(1);
    }
  }
  /*
   * "Loading": a shimmer - a soft band of brighter text sweeping across the
   * still, muted word (dots included), like a sheen of light. Theme-aware
   * (muted -> text color -> muted).
   */
  .loading {
    font-style: italic;
  }
  .wave {
    background: linear-gradient(
        100deg,
        var(--muted) 0%,
        var(--muted) 35%,
        var(--text) 50%,
        var(--muted) 65%,
        var(--muted) 100%
      )
      0 0 / 250% 100% no-repeat;
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    animation: shimmer 2s linear infinite;
  }
  @keyframes shimmer {
    from {
      background-position: 100% 0;
    }
    to {
      background-position: 0% 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .eq i,
    .wave {
      animation: none;
    }
    .eq i:nth-child(odd) {
      transform: scaleY(0.4);
    }
  }
</style>
