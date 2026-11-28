// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/streams/order - the Streams list's order (changed by dragging an entry).
//   PUT { ids: [...] }   -> every entry's id, in the new order -> the entries
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { reorderStreams } from '$lib/server/streams/streamsService';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ url, request }) => {
  const context = ContextServer.createBasic(url.searchParams.get('lang') ?? 'en');
  const body = await request.json().catch(() => null);
  try {
    return json(await reorderStreams(context, body?.ids));
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};
