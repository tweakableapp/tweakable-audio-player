// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/playlist/order - the playlist's order (changed by dragging an item).
//   PUT { ids: [...] }   -> every item's id, in the new order -> the items
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { reorderPlaylist } from '$lib/server/playlist/playlistService';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ url, request }) => {
  const context = ContextServer.createBasic(url.searchParams.get('lang') ?? 'en');
  const body = await request.json().catch(() => null);
  try {
    return json(await reorderPlaylist(context, body?.ids));
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};
