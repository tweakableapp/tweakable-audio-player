// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/playlist/<id>/hls[?u=<address>] - for an HLS stream (".m3u8") in the
// playlist: its playlist (no `u`) or one of the addresses that playlist names,
// fetched by the backend for the Player's hls.js (see hlsProxy.ts). Only HLS
// streams IN the playlist are served.
//==============================================================================

import { error } from '@sveltejs/kit';
import { isHlsUrl } from '$lib/common/hls';
import { ContextServer } from '$lib/server/context';
import { getItem } from '$lib/server/playlist/playlistService';
import { proxyHls } from '$lib/server/streams/hlsProxy';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url, request }) => {
  const item = await getItem(ContextServer.createBasic(), Number(params.id));
  if (!item || item.kind !== 'stream' || !isHlsUrl(item.source)) {
    throw error(404, 'Not an HLS stream in the playlist');
  }
  try {
    return await proxyHls(
      item.id,
      item.source,
      url.searchParams.get('u'),
      request.headers.get('range'),
    );
  } catch {
    throw error(502, 'The stream could not be reached');
  }
};
