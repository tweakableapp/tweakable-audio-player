// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/playlist/<id>/stream?try=N - for an online stream in the playlist: a
// redirect to its audio address, which the player's <audio> element follows. A
// plain stream URL redirects to itself; a .pls / .m3u playlist file to the N-th
// address it lists (try=0 the first; the player tries the next one when an
// address fails - radios often list several mirror servers). 404 once there is
// no N-th address. Only streams IN the playlist are served.
//==============================================================================

import { error, redirect } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { getItem } from '$lib/server/playlist/playlistService';
import { streamCandidates } from '$lib/server/streams/streamResolver';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url }) => {
  const item = await getItem(ContextServer.createBasic(), Number(params.id));
  if (!item || item.kind !== 'stream') throw error(404, 'Not a stream in the playlist');
  const n = Math.max(0, Number(url.searchParams.get('try')) || 0);
  const target = (await streamCandidates(item.source))[n];
  if (!target) throw error(404, 'No (more) stream address');
  throw redirect(302, target);
};
