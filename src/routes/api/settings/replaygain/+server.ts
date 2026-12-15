// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/settings/replaygain - read + save the ReplayGain settings ({ mode:
// off | track | album, preamp: dB }, Settings > Playback).
//
// The home page seeds the Player with them on the server (+page.server.ts);
// the settings PUT here when the user changes them, and tell the Player live
// so it needs no reload.
//==============================================================================

import { json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import {
  getReplayGainSettings,
  saveReplayGainSettings,
} from '$lib/server/settings/settingsService';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
  return json(await getReplayGainSettings(ContextServer.createBasic()));
};

export const PUT: RequestHandler = async ({ request }) => {
  const body = await request.json().catch(() => null);
  return json(await saveReplayGainSettings(ContextServer.createBasic(), body));
};
