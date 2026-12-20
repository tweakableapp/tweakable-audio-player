// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/recent/<id>/restore - continue a recent playlist: its items replace the
// playlist (kept as a recent one in turn).
//   POST { resume? } -> { items, index, position, skipped }: the playlist, the
//   item to play and where in it (seconds), and how many of its tracks were
//   left out (their file is gone). `resume`: the page's own resume point, as
//   for /api/playlist.
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { restoreRecentPlaylist } from '$lib/server/recent/recentService';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ url, params, request }) => {
  const body = await request.json().catch(() => null);
  const context = ContextServer.createBasic(url.searchParams.get('lang') ?? 'en');
  try {
    return json(await restoreRecentPlaylist(context, Number(params.id), body?.resume));
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};
