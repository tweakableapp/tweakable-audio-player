// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// +layout.server.ts - seed the app's interface language and the aurora effect
// for the first render.
//
// The app owns its language (Settings > Language, persisted in the app's own
// database). We read it on the SERVER so the very first paint - titlebar, page,
// settings - is already in the right language (no flash, no client round-trip).
// +layout.svelte hands it to the shared Context. Like the layout sizes, this is
// stable across launches because it lives in the DB, not localStorage (whose
// loopback origin changes every launch). The aurora switch (Settings >
// Appearance) is seeded the same way, so the effect is there from the first
// paint.
//==============================================================================

import { ContextServer } from '$lib/server/context';
import { getAurora, getLang } from '$lib/server/settings/settingsService';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async () => {
  const context = ContextServer.createBasic();
  return {
    lang: await getLang(context),
    aurora: await getAurora(context),
  };
};
