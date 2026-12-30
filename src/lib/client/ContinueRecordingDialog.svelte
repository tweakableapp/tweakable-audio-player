<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // ContinueRecordingDialog.svelte - the guard against recording for hours
  // without knowing it: after 30 minutes of recording the Player asks "Continue
  // recording?". Continue goes on for another 30 minutes; Stop recording (or
  // Escape) stops it - and so does the backend by itself when the countdown
  // runs out (see recorder.ts), so an unanswered question always stops it.
  //============================================================================

  import { getAppContext } from '$lib/common/context.svelte';
  import { formatTime } from '$lib/common/audio';
  import Dialog from './Dialog.svelte';

  interface Props {
    /**
     * When the recording started (ms since 1970).
     */
    startedAt: number;
    /**
     * When the recording stops unless continued (ms since 1970).
     */
    stopsAt: number;
    /**
     * The current time, ticked by the Player (ms since 1970).
     */
    now: number;
    oncontinue: () => void;
    onstop: () => void;
  }
  const { startedAt, stopsAt, now, oncontinue, onstop }: Props = $props();
  const context = getAppContext();

  const minutes = $derived(Math.round((now - startedAt) / 60000));
  const left = $derived(formatTime(Math.max(0, Math.ceil((stopsAt - now) / 1000))));

  let continueBtn: HTMLButtonElement | undefined = $state();
  $effect(() => continueBtn?.focus());
</script>

<Dialog
  title={context.t(
    'Continue recording?',
    "Continuer l'enregistrement ?",
    'Aufnahme fortsetzen?',
    '¿Continuar la grabación?',
    '録音を続けますか？',
  )}
  onclose={onstop}
>
  <p class="message">
    {context.t(
      `This stream has been recording for ${minutes} minutes. The recording stops in ${left} unless you continue it.`,
      `Ce flux est enregistré depuis ${minutes} minutes. L'enregistrement s'arrête dans ${left} si vous ne le poursuivez pas.`,
      `Dieser Stream wird seit ${minutes} Minuten aufgenommen. Die Aufnahme endet in ${left}, wenn du sie nicht fortsetzt.`,
      `Esta emisora lleva ${minutes} minutos grabándose. La grabación se detiene en ${left} si no la continúas.`,
      `このストリームを${minutes}分間録音しています。続行しない場合、録音はあと${left}で停止します。`,
    )}
  </p>
  <div class="ui-actions">
    <button class="ui-btn" type="button" onclick={onstop}>
      {context.t(
        'Stop recording',
        "Arrêter l'enregistrement",
        'Aufnahme beenden',
        'Detener la grabación',
        '録音を停止',
      )}
    </button>
    <button class="ui-btn primary" type="button" bind:this={continueBtn} onclick={oncontinue}>
      {context.t('Continue', 'Continuer', 'Weiter', 'Continuar', '続ける')}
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
