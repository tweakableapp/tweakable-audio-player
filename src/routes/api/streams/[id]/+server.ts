// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/streams/<id> - one entry of the Streams list.
//   PUT    { name, url, site? } -> change a stream -> the entries
//   DELETE                 -> delete a stream or a separator -> the entries
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { editStream, removeStream } from '$lib/server/streams/streamsService';
import type { RequestHandler } from './$types';

const contextFrom = (url: URL) => ContextServer.createBasic(url.searchParams.get('lang') ?? 'en');

export const PUT: RequestHandler = async ({ url, params, request }) => {
  const body = await request.json().catch(() => null);
  try {
    return json(await editStream(contextFrom(url), Number(params.id), body));
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};

export const DELETE: RequestHandler = async ({ url, params }) => {
  return json(await removeStream(contextFrom(url), Number(params.id)));
};
