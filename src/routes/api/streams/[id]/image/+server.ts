// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/streams/<id>/image - a stream's own image (shown as the album art while
// it plays).
//   PUT    (body: the image)     -> set it; Content-Type tells its type
//                                   (image/webp...) -> the entries
//   DELETE                       -> remove it -> the entries
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { removeImage, setImage } from '$lib/server/streams/streamsService';
import type { RequestHandler } from './$types';

const contextFrom = (url: URL) => ContextServer.createBasic(url.searchParams.get('lang') ?? 'en');

export const PUT: RequestHandler = async ({ url, params, request }) => {
  const data = new Uint8Array(await request.arrayBuffer());
  const type = (request.headers.get('content-type') ?? '').split(';')[0].trim();
  try {
    return json(await setImage(contextFrom(url), Number(params.id), data, type));
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};

export const DELETE: RequestHandler = async ({ url, params }) => {
  return json(await removeImage(contextFrom(url), Number(params.id)));
};
