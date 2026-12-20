// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/recent/<id> - one recent playlist.
//   DELETE -> forget it (an unknown id is ignored)
//==============================================================================

import { json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { forgetRecentPlaylist } from '$lib/server/recent/recentService';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = async ({ params }) => {
  await forgetRecentPlaylist(ContextServer.createBasic(), Number(params.id));
  return json({ ok: true });
};
