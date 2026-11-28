// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/playlist/<id>/now-playing?try=N - for an online stream in the playlist:
// what it is playing right now -> { title: "Artist - Title" | null } (see
// icyMetadata), read from the address the player is playing (the N-th one
// behind a .pls / .m3u, see ../stream). Only streams IN the playlist are looked
// up - this is not a way to make the app connect to any address.
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { getItem } from '$lib/server/playlist/playlistService';
import { nowPlaying } from '$lib/server/streams/icyMetadata';
import { streamCandidates } from '$lib/server/streams/streamResolver';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url }) => {
  const item = await getItem(ContextServer.createBasic(), Number(params.id));
  if (!item || item.kind !== 'stream') throw error(404, 'Not a stream in the playlist');
  const n = Math.max(0, Number(url.searchParams.get('try')) || 0);
  const target = (await streamCandidates(item.source))[n];
  return json({ title: target ? await nowPlaying(target) : null });
};
