// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/playlist/<id>/audio - the item's audio file, for the player's <audio>
// element (seekable: byte ranges are honored, see audioResponse). Only files IN
// the playlist are served - this is not a way to read any file on the disk.
//==============================================================================

import { error } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { getItem } from '$lib/server/playlist/playlistService';
import { audioResponse } from '$lib/server/playlist/audioResponse';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request }) => {
  const item = await getItem(ContextServer.createBasic(), Number(params.id));
  if (!item || item.kind !== 'track') throw error(404, 'Not in the playlist');
  return audioResponse(item.source, request.headers.get('range'));
};
