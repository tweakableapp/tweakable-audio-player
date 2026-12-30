// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// playerRecording.svelte.ts - the logic of the Player's record button:
// recording the online stream being played. The recording itself runs in the
// backend (recorder.ts); recording.svelte.ts is the page's link to it.
//
// It keeps the short note shown under the title for a while ("Recording saved:
// ...", or why it stopped), the clock of the "REC 1:23" badge and of "Continue
// recording?", the button's label, and the rules: a recording goes with its
// stream (playing something else stops it), and without a recording folder the
// button opens Settings > Recording instead. Create it during the Player's
// setup: it registers onMount / $effect, which live as long as the Player.
//==============================================================================

import { onDestroy, onMount, untrack } from 'svelte';
import type { Context } from '$lib/common/context.svelte';
import { Recording, type RecordingStatus } from './recording.svelte';

/**
 * How long the note stays under the title.
 */
const NOTE_MS = 12000;

export class PlayerRecording {
  /**
   * A short note about the recording under the title, for a while.
   */
  note: { text: string; error: boolean } | null = $state(null);
  /**
   * The clock of the REC badge and of "Continue recording?", ticking while it
   * records.
   */
  now = $state(Date.now());
  readonly recording: Recording;
  #context: Context;
  #currentId: () => number | null;
  #noteTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * `currentId` = the playlist item being played (Playback.currentId).
   */
  constructor(context: Context, currentId: () => number | null) {
    this.#context = context;
    this.#currentId = currentId;
    this.recording = new Recording(
      () => context.getCurrentLang(),
      (s) => this.#ended(s),
    );

    onMount(() => {
      void this.recording.refresh(); // the folder, and a recording already running
      const onFolder = (e: Event) =>
        (this.recording.folder = String((e as CustomEvent).detail ?? ''));
      window.addEventListener('tweakable:recording-folder-changed', onFolder);
      return () => window.removeEventListener('tweakable:recording-folder-changed', onFolder);
    });
    onDestroy(() => {
      this.recording.dispose();
      clearTimeout(this.#noteTimer);
    });

    $effect(() => {
      if (!this.recording.status.recording) return;
      this.now = Date.now();
      const timer = setInterval(() => (this.now = Date.now()), 1000);
      return () => clearInterval(timer);
    });

    // A recording goes with its stream: playing something else stops it.
    $effect(() => {
      const id = currentId();
      const { recording: on, itemId } = this.recording.status;
      if (on && itemId !== id && !this.recording.busy) untrack(() => void this.recording.stop());
    });
  }

  /**
   * The stream being played is being recorded.
   */
  readonly recordingThis = $derived.by(
    () => this.recording.status.recording && this.recording.status.itemId === this.#currentId(),
  );

  /**
   * The record button's label (for screen readers).
   */
  readonly title = $derived.by(() => {
    const t = this.#context.t.bind(this.#context);
    if (this.recordingThis)
      return t(
        'Stop recording',
        "Arrêter l'enregistrement",
        'Aufnahme beenden',
        'Detener la grabación',
        '録音を停止',
      );
    return this.recording.folder
      ? t(
          `Record this stream to ${this.recording.folder}`,
          `Enregistrer ce flux dans ${this.recording.folder}`,
          `Diesen Stream in ${this.recording.folder} aufnehmen`,
          `Grabar esta emisora en ${this.recording.folder}`,
          `このストリームを${this.recording.folder}に録音`,
        )
      : t(
          'Record this stream (choose a recording folder first)',
          "Enregistrer ce flux (choisissez d'abord un dossier d'enregistrement)",
          'Diesen Stream aufnehmen (wähle zuerst einen Aufnahmeordner)',
          'Grabar esta emisora (primero elige una carpeta de grabaciones)',
          'このストリームを録音（先に録音フォルダーを選択）',
        );
  });

  #showNote(text: string, error = false) {
    clearTimeout(this.#noteTimer);
    this.note = { text, error };
    this.#noteTimer = setTimeout(() => (this.note = null), NOTE_MS);
  }

  /**
   * A recording ended, however it ended: say how, and where it was saved.
   */
  #ended(s: RecordingStatus) {
    const t = this.#context.t.bind(this.#context);
    const name = s.file.split(/[\\/]/).pop() ?? '';
    if (s.endReason === 'user') {
      if (name)
        this.#showNote(
          t(
            `Recording saved: ${name}`,
            `Enregistrement sauvegardé : ${name}`,
            `Aufnahme gespeichert: ${name}`,
            `Grabación guardada: ${name}`,
            `録音を保存しました：${name}`,
          ),
        );
    } else if (s.endReason === 'guard') {
      this.#showNote(
        name
          ? t(
              `Recording stopped (not continued). Saved: ${name}`,
              `Enregistrement arrêté (non poursuivi). Enregistré : ${name}`,
              `Aufnahme beendet (nicht fortgesetzt). Gespeichert: ${name}`,
              `Grabación detenida (no se continuó). Archivo guardado: ${name}`,
              `録音を停止しました（続行されませんでした）。保存しました：${name}`,
            )
          : t(
              'Recording stopped (not continued).',
              'Enregistrement arrêté (non poursuivi).',
              'Aufnahme beendet (nicht fortgesetzt).',
              'Grabación detenida (no se continuó).',
              '録音を停止しました（続行されませんでした）。',
            ),
      );
    } else if (s.endReason === 'dropped') {
      this.#showNote(
        name
          ? t(
              `The stream dropped: recording stopped. Saved: ${name}`,
              `Le flux s'est coupé : enregistrement arrêté. Enregistré : ${name}`,
              `Der Stream ist abgebrochen: Die Aufnahme wurde beendet. Gespeichert: ${name}`,
              `Se cortó la emisora: la grabación se detuvo. Archivo guardado: ${name}`,
              `ストリームが切断されました：録音を停止しました。保存しました：${name}`,
            )
          : t(
              'The stream dropped: recording stopped.',
              "Le flux s'est coupé : enregistrement arrêté.",
              'Der Stream ist abgebrochen: Die Aufnahme wurde beendet.',
              'Se cortó la emisora: la grabación se detuvo.',
              'ストリームが切断されました：録音を停止しました。',
            ),
        true,
      );
    } else if (s.endReason === 'disk') {
      this.#showNote(
        t(
          'The recording could not be written to the disk.',
          "L'enregistrement n'a pas pu être écrit sur le disque.",
          'Die Aufnahme konnte nicht auf die Festplatte geschrieben werden.',
          'No se pudo escribir la grabación en el disco.',
          '録音をディスクに書き込めませんでした。',
        ),
        true,
      );
    }
  }

  /**
   * The record button: stop the recording of this stream, or start recording
   * the online stream being played (`live`), from the address the player is on
   * (`streamTry`), named after what it plays now (`title`, when known).
   */
  async toggle(live: boolean, streamTry: number, title: string) {
    if (this.recordingThis) {
      await this.recording.stop();
      return;
    }
    const itemId = this.#currentId();
    if (!live || itemId == null) return;
    if (!this.recording.folder) {
      // No folder yet: open the setting where it is chosen.
      window.dispatchEvent(
        new CustomEvent('tweakable:open-settings', { detail: { section: 'recording' } }),
      );
      return;
    }
    try {
      this.note = null;
      await this.recording.start(itemId, streamTry, title);
    } catch (err) {
      this.#showNote(
        err instanceof Error && err.message
          ? err.message
          : this.#context.t(
              'The recording could not start.',
              "L'enregistrement n'a pas pu démarrer.",
              'Die Aufnahme konnte nicht starten.',
              'No se pudo iniciar la grabación.',
              '録音を開始できませんでした。',
            ),
        true,
      );
    }
  }
}
