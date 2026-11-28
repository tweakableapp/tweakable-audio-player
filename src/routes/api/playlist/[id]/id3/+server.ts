// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/playlist/<id>/id3 - a track's ID3 tags.
//   DELETE -> remove them from its file (rewritten); returns the playlist (its
//             title / artist / album now come from its other tags, or its file
//             name).
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { removeItemId3 } from '$lib/server/playlist/playlistService';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = async ({ url, params }) => {
  const context = ContextServer.createBasic(url.searchParams.get('lang') ?? 'en');
  try {
    return json(await removeItemId3(context, Number(params.id)));
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};
