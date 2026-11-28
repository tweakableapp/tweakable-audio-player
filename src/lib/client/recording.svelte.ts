// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// recording.svelte.ts - recording the online stream being played (the Player's
// record button), as the page sees it. The recording itself runs in the backend
// (/api/recording, recorder.ts): this mirrors its status, asks it to start /
// stop / continue, and checks on it every few seconds while it records, since
// it can end by itself (the stream dropped, "Continue recording?" not answered
// in time).
//==============================================================================

/**
 * The backend's recording status (see RecordingStatus in recorder.ts).
 */
export interface RecordingStatus {
  recording: boolean;
  itemId: number | null;
  startedAt: number | null;
  askAt: number | null;
  stopsAt: number | null;
  file: string;
  bytes: number;
  endReason: 'user' | 'guard' | 'dropped' | 'disk' | null;
}

const CHECK_EVERY_MS = 3000;

export class Recording {
  status: RecordingStatus = $state({
    recording: false,
    itemId: null,
    startedAt: null,
    askAt: null,
    stopsAt: null,
    file: '',
    bytes: 0,
    endReason: null,
  });
  /**
   * The recording folder (Settings > Recording); '' while none is chosen.
   */
  folder = $state('');
  /**
   * A start / stop is on its way.
   */
  busy = $state(false);
  #lang: () => string;
  #onEnded: (status: RecordingStatus) => void;
  #timer: ReturnType<typeof setInterval> | null = null;

  /**
   * `onEnded` is told when a recording ends, however it ended
   * (status.endReason).
   */
  constructor(lang: () => string, onEnded: (status: RecordingStatus) => void) {
    this.#lang = lang;
    this.#onEnded = onEnded;
  }

  #url(p: string) {
    return `${p}?lang=${this.#lang()}`;
  }

  /**
   * Take the backend's answer; tell when a recording we knew of has ended.
   */
  #take(next: RecordingStatus & { folder?: string }) {
    const wasRecording = this.status.recording;
    if (typeof next.folder === 'string') this.folder = next.folder;
    this.status = {
      recording: next.recording,
      itemId: next.itemId,
      startedAt: next.startedAt,
      askAt: next.askAt,
      stopsAt: next.stopsAt,
      file: next.file,
      bytes: next.bytes,
      endReason: next.endReason,
    };
    this.#watch();
    if (wasRecording && !next.recording) this.#onEnded(this.status);
  }

  /**
   * Check on the backend every few seconds while it records.
   */
  #watch() {
    if (this.status.recording && !this.#timer) {
      this.#timer = setInterval(() => void this.refresh(), CHECK_EVERY_MS);
    } else if (!this.status.recording && this.#timer) {
      clearInterval(this.#timer);
      this.#timer = null;
    }
  }

  async #call(method: string, path: string, body?: object) {
    const res = await fetch(this.#url(path), {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const message = (await res.json().catch(() => null))?.message;
      // No message of its own: the caller says it in the page's language.
      throw new Error(typeof message === 'string' ? message : '');
    }
    this.#take(await res.json());
  }

  /**
   * Fetch the status (and the folder) again.
   */
  async refresh() {
    await this.#call('GET', '/api/recording').catch(() => {
      /* backend unreachable: the next check will tell */
    });
  }

  /**
   * Start recording playlist item `itemId` (an online stream), from the address
   * the player is on (`streamTry`); the file is named after `title` (what it
   * plays now, "Artist - Title") when known. Throws with a message for the user
   * if it can't.
   */
  async start(itemId: number, streamTry: number, title = '') {
    this.busy = true;
    try {
      await this.#call('POST', '/api/recording', { itemId, try: streamTry, title });
    } finally {
      this.busy = false;
    }
  }

  async stop() {
    this.busy = true;
    try {
      await this.#call('DELETE', '/api/recording');
    } catch {
      /* backend unreachable: nothing more to do from here */
    } finally {
      this.busy = false;
    }
  }

  /**
   * "Continue recording?" answered yes.
   */
  async continue() {
    await this.#call('POST', '/api/recording/continue').catch(() => {});
  }

  dispose() {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }
}
