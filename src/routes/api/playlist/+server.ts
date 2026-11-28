// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/playlist - the playlist.
//   POST   { paths: [...], replace? } -> add dropped files / folders (or, with
//          replace: true, put them in place of the playlist)
//          -> { items, added }
//   POST   { stream: id, replace? }  -> the same with an online stream of the
//          Streams list
//   Both take `at`: the index where to insert (where it was dropped; absent =
//   at the end).
//   DELETE                      -> empty it
// The page seeds the list from the SSR load (+page.server.ts) and uses these
// when it changes.
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { addPaths, addStreamToPlaylist, clearPlaylist } from '$lib/server/playlist/playlistService';
import type { RequestHandler } from './$types';

const contextFrom = (url: URL) => ContextServer.createBasic(url.searchParams.get('lang') ?? 'en');

export const POST: RequestHandler = async ({ url, request }) => {
  const body = await request.json().catch(() => null);
  try {
    const context = contextFrom(url);
    const replace = body?.replace === true;
    const at = body?.at ?? null;
    if (body?.stream != null) {
      return json(await addStreamToPlaylist(context, body.stream, replace, at));
    }
    return json(await addPaths(context, body?.paths, replace, at));
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};

export const DELETE: RequestHandler = async ({ url }) => {
  await clearPlaylist(contextFrom(url));
  return json({ ok: true });
};
