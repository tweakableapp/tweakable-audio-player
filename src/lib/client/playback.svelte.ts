// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// playback.svelte.ts - what is playing and the playlist, shared by the Playlist
// and the Player.
//
// The page (+page.svelte) creates ONE Playback, seeded with the playlist loaded
// on the server, and hands it to the panels: the Playlist shows `items` and
// asks to play one; the Player watches `source` and plays the item it points to
// (a track streamed by the backend, or an online stream from its own address,
// reached through the backend). Files dropped on the Player or opened with the
// app, and a double-clicked stream of the Streams list, REPLACE the playlist
// and play at once.
// Next / Previous move through the playlist from the item being played.
// A playlist replaced or cleared after something in it was played is kept by
// the backend as a recent one (/api/recent): the Playlist bar's "Recent" menu
// continues it where it was left (restoreRecent). Dropping a list again that
// was left part way offers to continue it (`resumeOffer`).
//
// Every change to the playlist goes to the backend (/api/playlist), which
// stores it in the app's database, and the list the backend sends back replaces
// `items`.
//==============================================================================

import type { PlaylistItem } from '$lib/common/playlist';
import type { RecentPlaylist } from '$lib/common/recent';

/**
 * What the Player should play. `seq` changes on every request, so asking again
 * for the item already playing (a double-click on it) starts it over. A source
 * restored at launch (what was playing at the last quit) is only loaded, not
 * played: `autoplay` false, `startAt` where it was.
 */
export interface PlaySource {
  item: PlaylistItem;
  seq: number;
  autoplay: boolean;
  /**
   * Where to start, in seconds (a track only).
   */
  startAt: number;
}

/**
 * What was playing, remembered across launches (/api/settings/resume).
 */
export interface Resume {
  itemId: number;
  position: number;
  /**
   * The playlist's last item played to its end.
   */
  finished?: true;
}

export class Playback {
  items: PlaylistItem[] = $state([]);
  source: PlaySource | null = $state(null);
  /**
   * Whether the Player's audio is playing right now (false when paused or
   * stopped).
   */
  playing = $state(false);
  /**
   * Bumped when the album art of what is playing may have changed (a stream's
   * image was set or removed): the Player then fetches it again.
   */
  artVersion = $state(0);
  /**
   * Where the Player is in what it plays, in seconds (0 for an online stream),
   * kept up to date by the Player. Not reactive: read when the playlist is
   * replaced, so the recent copy of the old one has the exact place.
   */
  position = 0;
  /**
   * The list just dropped in place of the playlist is a recent playlist left
   * part way through: the page offers to continue it (null when not, or once
   * answered).
   */
  resumeOffer: RecentPlaylist | null = $state(null);
  /**
   * How many tracks of the recent playlist just continued were left out (their
   * file is gone): the page tells it (0 = nothing to tell).
   */
  skippedTracks = $state(0);
  #seq = 0;
  /**
   * When the item being played is removed from the playlist, it keeps playing;
   * Next / Previous then go from the place it had (the item that took its place
   * is "next").
   */
  #removedAt: number | null = $state(null);
  #lang: () => string;

  constructor(items: PlaylistItem[], lang: () => string, resume: Resume | null = null) {
    this.items = items;
    this.#lang = lang;
    // Show what was playing at the last quit again, paused where it was.
    const item = resume && items.find((it) => it.id === resume.itemId);
    if (item) this.source = { item, seq: ++this.#seq, autoplay: false, startAt: resume.position };
  }

  /**
   * The id of the playlist item being played, or null.
   */
  get currentId(): number | null {
    return this.source?.item.id ?? null;
  }

  /**
   * Where Next / Previous start from: the current item's index (or, when it is
   * not in the playlist, the index of the item that took its place, minus a
   * half: between its neighbours). null if none.
   */
  #anchor(): number | null {
    const id = this.currentId;
    if (id == null) return null;
    const i = this.items.findIndex((it) => it.id === id);
    if (i >= 0) return i;
    return this.#removedAt == null ? null : this.#removedAt - 0.5;
  }

  get hasNext(): boolean {
    const a = this.#anchor();
    return a != null && Math.floor(a + 1) < this.items.length;
  }

  get hasPrevious(): boolean {
    const a = this.#anchor();
    return a != null && Math.ceil(a - 1) >= 0;
  }

  /**
   * Play `item`, from `startAt` seconds (a track only).
   */
  play(item: PlaylistItem, startAt = 0) {
    this.#removedAt = null;
    this.source = { item, seq: ++this.#seq, autoplay: true, startAt };
  }

  /**
   * Remember what is playing and where (seconds), for the next launch -
   * `finished` when the playlist's last item just played to its end.
   */
  saveResume(position: number, finished = false) {
    const itemId = this.currentId;
    if (itemId == null) return;
    this.position = position;
    void fetch(this.#url('/api/settings/resume'), {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ itemId, position, ...(finished ? { finished: true } : {}) }),
    }).catch(() => {
      /* backend unreachable - the next save retries */
    });
  }

  /**
   * The resume point to send with a request that replaces or clears the
   * playlist, while something plays (the one saved is up to 5 s old); null
   * otherwise (pausing or stopping saved it already).
   */
  #resumeNow(): Resume | null {
    const itemId = this.currentId;
    if (itemId == null || !this.playing) return null;
    return { itemId, position: this.position };
  }

  /**
   * Play the next item; false if there is none (end of the playlist).
   */
  next(): boolean {
    if (!this.hasNext) return false;
    this.play(this.items[Math.floor((this.#anchor() as number) + 1)]);
    return true;
  }

  /**
   * Play the previous item; false if there is none.
   */
  previous(): boolean {
    if (!this.hasPrevious) return false;
    this.play(this.items[Math.ceil((this.#anchor() as number) - 1)]);
    return true;
  }

  #url(p: string) {
    return `${p}?lang=${this.#lang()}`;
  }

  /**
   * Add dropped files / folders (absolute paths) at index `at` (where they were
   * dropped; null = at the end). Returns how many tracks were added.
   */
  async add(paths: string[], at: number | null = null): Promise<number> {
    return (await this.#post(paths, false, at)).added;
  }

  /**
   * Replace the playlist with dropped / opened files and folders and play the
   * first track.
   * Returns how many tracks were added; 0 leaves the playlist (and what is
   * playing) as it was.
   */
  async replace(paths: string[]): Promise<number> {
    const { added, resumable } = await this.#post(paths, true);
    if (added && this.items.length) {
      this.resumeOffer = resumable ?? null;
      this.play(this.items[0]);
    }
    return added;
  }

  /**
   * Replace the playlist with an online stream of the Streams list, and play
   * it.
   */
  async playStream(streamId: number) {
    await this.#post({ stream: streamId }, true);
    if (this.items.length) this.play(this.items[0]);
  }

  /**
   * Add an online stream of the Streams list at index `at` of the playlist
   * (null = at the end).
   */
  async addStream(streamId: number, at: number | null = null) {
    await this.#post({ stream: streamId }, false, at);
  }

  async #post(
    what: string[] | { stream: number },
    replace: boolean,
    at: number | null = null,
  ): Promise<{ added: number; resumable?: RecentPlaylist | null }> {
    const res = await fetch(this.#url('/api/playlist'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...(Array.isArray(what) ? { paths: what } : what),
        replace,
        at,
        ...(replace ? { resume: this.#resumeNow() } : {}),
      }),
    });
    if (!res.ok) throw new Error(await res.text());
    const { items, added, resumable } = (await res.json()) as {
      items: PlaylistItem[];
      added: number;
      resumable?: RecentPlaylist | null;
    };
    this.items = items;
    if (added) {
      this.resumeOffer = null;
      this.skippedTracks = 0;
    }
    return { added, resumable };
  }

  /**
   * The recent playlists (the Playlist bar's "Recent" menu), the latest first.
   */
  async listRecent(): Promise<RecentPlaylist[]> {
    const res = await fetch(this.#url('/api/recent'));
    if (!res.ok) throw new Error(await res.text());
    return (await res.json()) as RecentPlaylist[];
  }

  /**
   * Continue the recent playlist `id`: it replaces the playlist and plays from
   * where it was left (from its start when it had been heard to its end).
   */
  async restoreRecent(id: number) {
    const res = await fetch(this.#url(`/api/recent/${id}/restore`), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resume: this.#resumeNow() }),
    });
    // The backend's own message (in the page's language): its files are gone...
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? '');
    const { items, index, position, skipped } = (await res.json()) as {
      items: PlaylistItem[];
      index: number;
      position: number;
      skipped: number;
    };
    this.items = items;
    this.resumeOffer = null;
    this.skippedTracks = skipped;
    const item = items[index] ?? items[0];
    if (item) this.play(item, item.kind === 'track' ? position : 0);
  }

  /**
   * Forget the recent playlist `id`.
   */
  async forgetRecent(id: number) {
    const res = await fetch(this.#url(`/api/recent/${id}`), { method: 'DELETE' });
    if (!res.ok) throw new Error(await res.text());
    if (this.resumeOffer?.id === id) this.resumeOffer = null;
  }

  /**
   * Put the playlist in a new order (`ids`: every item's id). Shown at once;
   * put back, and an error thrown, if it could not be saved.
   */
  async reorder(ids: number[]) {
    const before = this.items;
    const byId: Record<number, PlaylistItem> = Object.fromEntries(before.map((it) => [it.id, it]));
    this.items = ids.map((id) => byId[id]).filter((it) => it !== undefined);
    try {
      const res = await fetch(this.#url('/api/playlist/order'), {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) throw new Error(await res.text());
      this.items = (await res.json()) as PlaylistItem[];
    } catch (err) {
      this.items = before;
      throw err;
    }
  }

  /**
   * Remove the items `ids` (one, or several selected together).
   */
  async remove(ids: number[]) {
    const current = this.items.findIndex((it) => it.id === this.currentId);
    const res = await fetch(this.#url('/api/playlist/remove'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids }),
    });
    if (!res.ok) throw new Error(await res.text());
    // The item being played is among the removed ones: Next goes on with the
    // first item after it that stays.
    if (current >= 0 && ids.includes(this.currentId as number)) {
      this.#removedAt = this.items.slice(0, current).filter((it) => !ids.includes(it.id)).length;
    }
    this.items = (await res.json()) as PlaylistItem[];
  }

  async clear() {
    const res = await fetch(this.#url('/api/playlist'), {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resume: this.#resumeNow() }),
    });
    if (!res.ok) throw new Error(await res.text());
    if (this.currentId != null) this.#removedAt = 0;
    this.items = [];
    this.resumeOffer = null;
    this.skippedTracks = 0;
  }

  /**
   * The image of the Streams list entry `streamId` changed: refresh the art if
   * it is playing.
   */
  streamImageChanged(streamId: number) {
    const item = this.source?.item;
    if (item?.kind !== 'stream') return;
    // When the page's copy of the item has no streamId, refresh it anyway: the
    // backend's own record knows which stream it is, and an extra refresh is
    // harmless.
    if (item.streamId == null || item.streamId === streamId) this.artVersion++;
  }

  /**
   * Record a track's real duration, measured while playing it (shown in the
   * playlist).
   */
  setDuration(id: number, seconds: number) {
    const item = this.items.find((it) => it.id === id);
    if (item) item.duration = seconds;
    void fetch(this.#url(`/api/playlist/${id}`), {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ duration: seconds }),
    }).catch(() => {
      /* not remembered this time - measured again on the next play */
    });
  }
}
