// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/settings/aurora - read + save the aurora effect switch (Settings >
// Appearance).
//
// The layout seeds the initial value on the server (+layout.server.ts); the
// settings PUT here when the user flips the switch, and tell the layout live so
// it needs no reload.
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { getAurora, saveAurora } from '$lib/server/settings/settingsService';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
  return json({ on: await getAurora(ContextServer.createBasic()) });
};

export const PUT: RequestHandler = async ({ request }) => {
  const body = await request.json().catch(() => null);
  try {
    const on = await saveAurora(ContextServer.createBasic(), body?.on);
    return json({ on });
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};
