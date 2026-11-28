// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/settings/recording-folder - read + save the folder recorded streams go
// to (Settings > Recording).
//   GET                 -> { folder }   ('' when none is set)
//   PUT { folder }      -> { folder }   (an absolute path, or '' to unset it)
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { getRecordingFolder, saveRecordingFolder } from '$lib/server/settings/settingsService';
import type { RequestHandler } from './$types';

const contextFrom = (url: URL) => ContextServer.createBasic(url.searchParams.get('lang') ?? 'en');

export const GET: RequestHandler = async ({ url }) => {
  return json({ folder: await getRecordingFolder(contextFrom(url)) });
};

export const PUT: RequestHandler = async ({ url, request }) => {
  const body = await request.json().catch(() => null);
  try {
    return json({ folder: await saveRecordingFolder(contextFrom(url), body?.folder) });
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};
