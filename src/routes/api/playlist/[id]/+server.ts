// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/playlist/<id> - one playlist item (removing: /api/playlist/remove).
//   PATCH  { duration }         -> record its real duration (measured by the
//                                  player)
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { setDuration } from '$lib/server/playlist/playlistService';
import type { RequestHandler } from './$types';

const contextFrom = (url: URL) => ContextServer.createBasic(url.searchParams.get('lang') ?? 'en');

export const PATCH: RequestHandler = async ({ url, params, request }) => {
  const body = await request.json().catch(() => null);
  try {
    await setDuration(contextFrom(url), Number(params.id), body?.duration);
    return json({ ok: true });
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};
