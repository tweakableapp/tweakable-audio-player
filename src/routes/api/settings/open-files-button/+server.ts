// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/settings/open-files-button - read + save the switch of the "open files"
// button on the Playlist bar (Settings > Appearance; on by default).
//
// The home page seeds the initial value on the server (+page.server.ts); the
// settings PUT here when the user flips the switch, and tell the page live so
// it needs no reload.
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { getOpenFilesButton, saveOpenFilesButton } from '$lib/server/settings/settingsService';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
  return json({ on: await getOpenFilesButton(ContextServer.createBasic()) });
};

export const PUT: RequestHandler = async ({ request }) => {
  const body = await request.json().catch(() => null);
  try {
    const on = await saveOpenFilesButton(ContextServer.createBasic(), body?.on);
    return json({ on });
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};
