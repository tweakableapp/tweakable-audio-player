// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/playlist/<id>/replaygain - a playlist track's ReplayGain ({ trackGain,
// albumGain }, in dB or null), read from its tags when the Player starts it
// (see replayGain.ts); 404 if it is not a track of the playlist.
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { getReplayGain } from '$lib/server/playlist/replayGain';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
  const gain = await getReplayGain(ContextServer.createBasic(), Number(params.id));
  if (!gain) throw error(404, 'Unknown track');
  return json(gain);
};
