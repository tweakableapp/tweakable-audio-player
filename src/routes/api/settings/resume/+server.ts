// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/settings/resume - what is playing ({ itemId, position }), so the next
// launch shows it again.
//
// The page seeds it from the SSR load (+page.server.ts); the Player PUTs here
// (through playback.svelte.ts) while it plays, and on pause / seek / stop.
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { saveResume } from '$lib/server/settings/settingsService';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ request }) => {
  const body = await request.json().catch(() => null);
  try {
    return json(await saveResume(ContextServer.createBasic(), body));
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};
