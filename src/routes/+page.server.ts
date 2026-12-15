// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// +page.server.ts - server-side load for the home page.
//
// Reads what the first render needs from the app's own database on the SERVER -
// the saved UI layout (panel sizes, the playlist's zoom), the playlist, the
// streams, what was playing, the player's volume and whether the Playlist bar
// shows its "open files" button - so the page arrives
// complete (no flash, no client round-trip). This is also why the layout
// persists across launches: the DB is stable, unlike localStorage (keyed by the
// loopback origin, which changes every launch).
//==============================================================================

import { ContextServer } from '$lib/server/context';
import {
  getLang,
  getLayout,
  getOpenFilesButton,
  getReplayGainSettings,
  getResume,
  getVolume,
} from '$lib/server/settings/settingsService';
import { listItems } from '$lib/server/playlist/playlistService';
import { listStreams, seedSampleStreamsOnce } from '$lib/server/streams/streamsService';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
  const basic = ContextServer.createBasic();
  const context = ContextServer.createBasic(await getLang(basic));
  // A fresh install starts with a few example radios (once, into an empty
  // list).
  await seedSampleStreamsOnce(context);
  const playlist = await listItems(context);
  // What was playing at the last quit - only if it is still in the playlist.
  const resume = await getResume(context);
  return {
    layout: await getLayout(context),
    playlist,
    streams: await listStreams(context),
    resume: resume && playlist.some((it) => it.id === resume.itemId) ? resume : null,
    volume: await getVolume(context),
    replayGain: await getReplayGainSettings(context),
    openFilesButton: await getOpenFilesButton(context),
  };
};
