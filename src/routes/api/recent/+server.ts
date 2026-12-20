// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/recent - the recent playlists (the Playlist bar's "Recent" menu): the
// playlists replaced or cleared after something in them was played.
//   GET -> RecentPlaylist[], the latest first
// Continue one: /api/recent/<id>/restore; forget one: DELETE /api/recent/<id>.
//==============================================================================

import { json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { listRecentPlaylists } from '$lib/server/recent/recentService';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
  const context = ContextServer.createBasic(url.searchParams.get('lang') ?? 'en');
  return json(await listRecentPlaylists(context));
};
