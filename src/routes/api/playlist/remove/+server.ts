// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/playlist/remove - remove items from the playlist (one, or several
// selected together).
//   POST { ids: [...] }   -> the remaining items
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { removeItems } from '$lib/server/playlist/playlistService';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ url, request }) => {
  const context = ContextServer.createBasic(url.searchParams.get('lang') ?? 'en');
  const body = await request.json().catch(() => null);
  try {
    return json(await removeItems(context, body?.ids));
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};
