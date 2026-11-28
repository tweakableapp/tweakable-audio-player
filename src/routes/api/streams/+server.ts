// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/streams - the Streams list.
//   POST { kind: 'stream', name, url, site? } -> add a stream at the top
//                                             -> the entries
//   POST { kind: 'separator' }            -> add a separator at the top
//                                             -> the entries
// The page seeds the list from the SSR load (+page.server.ts) and uses these
// when it changes.
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { addStream } from '$lib/server/streams/streamsService';
import type { RequestHandler } from './$types';

const contextFrom = (url: URL) => ContextServer.createBasic(url.searchParams.get('lang') ?? 'en');

export const POST: RequestHandler = async ({ url, request }) => {
  const body = await request.json().catch(() => null);
  try {
    return json(await addStream(contextFrom(url), body));
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};
