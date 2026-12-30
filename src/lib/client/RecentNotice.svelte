<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // RecentNotice.svelte - a slim bar on top of the Playlist about the recent
  // playlists (RecentPlaylists.svelte), shown only when there is something to
  // say:
  // - the list just dropped in place of the playlist (e.g. the same album
  //   folder again) was left part way through last time
  //   (playback.resumeOffer): "Continue" plays it from there;
  // - a recent playlist was just continued, but some of its tracks were left
  //   out because their file is gone (playback.skippedTracks).
  // Its "x" closes it; changing the playlist again does too.
  //============================================================================

  import { getAppContext } from '$lib/common/context.svelte';
  import type { Playback } from './playback.svelte';
  import { leftAt, type RecentPlaylist } from '$lib/common/recent';
  import Icon from './Icon.svelte';
  import { swallowSecondClick } from './clickThrough';

  const { playback }: { playback: Playback } = $props();

  const context = getAppContext();
  const t = context.t.bind(context);
  const closeLabel = $derived(t('Close', 'Fermer', 'Schließen', 'Cerrar', '閉じる'));

  let error = $state('');

  /**
   * "You were at track 5 of 12, 2:31 in." (the track alone for a list of one).
   */
  function whereYouWere(offer: RecentPlaylist): string {
    const { track: i, count: n, time } = leftAt(offer);
    if (n === 1)
      return t(
        `You were ${time} in.`,
        `Vous en étiez à ${time}.`,
        `Du warst bei ${time}.`,
        `Te quedaste en ${time}.`,
        `${time}まで再生していました。`,
      );
    return time
      ? t(
          `You were at track ${i} of ${n}, ${time} in.`,
          `Vous en étiez à la piste ${i} sur ${n}, à ${time}.`,
          `Du warst bei Titel ${i} von ${n}, bei ${time}.`,
          `Te quedaste en la pista ${i} de ${n}, en ${time}.`,
          `${n}曲中${i}曲目の${time}まで再生していました。`,
        )
      : t(
          `You were at track ${i} of ${n}.`,
          `Vous en étiez à la piste ${i} sur ${n}.`,
          `Du warst bei Titel ${i} von ${n}.`,
          `Te quedaste en la pista ${i} de ${n}.`,
          `${n}曲中${i}曲目まで再生していました。`,
        );
  }

  async function continueIt() {
    // The bar goes away and the Playlist moves up under the pointer: a
    // double-click's second click must not play one of its rows.
    swallowSecondClick();
    const offer = playback.resumeOffer;
    if (!offer) return;
    error = '';
    try {
      await playback.restoreRecent(offer.id);
    } catch (err) {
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
    }
  }

  function close() {
    swallowSecondClick(); // as for Continue
    playback.resumeOffer = null;
    playback.skippedTracks = 0;
    error = '';
  }
</script>

{#if playback.resumeOffer}
  {@const offer = playback.resumeOffer}
  <div class="notice" role="status">
    <span class="text">
      {#if error}
        <span class="error">{error}</span>
      {:else}
        {whereYouWere(offer)}
      {/if}
    </span>
    <button class="ui-btn primary small" type="button" onclick={() => void continueIt()}>
      {t('Continue', 'Reprendre', 'Weiter', 'Continuar', '続ける')}
    </button>
    <button
      class="ui-icon-btn"
      type="button"
      title={closeLabel}
      aria-label={closeLabel}
      onclick={close}
    >
      <Icon name="close" size={14} />
    </button>
  </div>
{:else if playback.skippedTracks}
  {@const n = playback.skippedTracks}
  <div class="notice" role="status">
    <span class="text">
      {n === 1
        ? t(
            'One track was left out: its file is no longer there.',
            "Une piste a été laissée de côté : son fichier n'est plus là.",
            'Ein Titel wurde ausgelassen: seine Datei ist nicht mehr da.',
            'Se omitió una pista: su archivo ya no está.',
            '1曲を除外しました：ファイルがもう存在しません。',
          )
        : t(
            `${n} tracks were left out: their files are no longer there.`,
            `${n} pistes ont été laissées de côté : leurs fichiers ne sont plus là.`,
            `${n} Titel wurden ausgelassen: ihre Dateien sind nicht mehr da.`,
            `Se omitieron ${n} pistas: sus archivos ya no están.`,
            `${n}曲を除外しました：ファイルがもう存在しません。`,
          )}
    </span>
    <button
      class="ui-icon-btn"
      type="button"
      title={closeLabel}
      aria-label={closeLabel}
      onclick={close}
    >
      <Icon name="close" size={14} />
    </button>
  </div>
{/if}

<style>
  .notice {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 6px 5px 12px;
    border-bottom: 1px solid var(--border);
    background: color-mix(in srgb, var(--accent) 10%, var(--pane-bg));
    font-size: 0.82rem;
  }
  .text {
    flex: 1;
    min-width: 0;
  }
  .error {
    color: var(--danger);
  }
  .small {
    padding: 2px 10px;
    font-size: 0.78rem;
  }
</style>
