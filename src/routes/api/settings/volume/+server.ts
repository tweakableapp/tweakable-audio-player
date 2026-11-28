// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/settings/volume - the Player's volume ({ level: 0-100, muted }),
// remembered across launches.
//
// The page seeds it from the SSR load (+page.server.ts); the Player's volume
// control (VolumeControl.svelte) PUTs here shortly after it changes.
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { saveVolume } from '$lib/server/settings/settingsService';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ request }) => {
  const body = await request.json().catch(() => null);
  try {
    return json(await saveVolume(ContextServer.createBasic(), body));
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};
