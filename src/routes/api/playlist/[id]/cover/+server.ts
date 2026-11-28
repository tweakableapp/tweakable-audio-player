// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/playlist/<id>/cover - the item's album art (embedded in the file, else
// the cover image in its folder), as an image; 404 if it has none.
//==============================================================================

import { error } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { getItemCover } from '$lib/server/playlist/playlistService';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
  const cover = await getItemCover(ContextServer.createBasic(), Number(params.id));
  if (!cover) throw error(404, 'No cover');
  return new Response(new Uint8Array(cover.data), {
    headers: { 'content-type': cover.type, 'cache-control': 'no-store' },
  });
};
