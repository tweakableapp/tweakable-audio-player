// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// ufo.ts - the UFO easter egg (Ufo.svelte): it comes each time a song by The
// Shaggs (or The Spaggs, the band on the website's screenshot) starts playing -
// "the shaggs" / "the spaggs", with a space, an underscore or nothing between
// the words ("TheSpaggs"), in any case, found in the band, the title, the album
// or the file's path (Player.svelte; for a radio, in the "Artist - Title" it
// sends).
//==============================================================================

const SHAGGS = /the[ _]?s[hp]aggs/i;

/**
 * Whether any of these texts names The Shaggs (or The Spaggs).
 */
export function isShaggs(...texts: (string | null | undefined)[]): boolean {
  return texts.some((text) => !!text && SHAGGS.test(text));
}
