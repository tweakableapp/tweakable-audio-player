// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// streams.ts - an entry of the Streams list (an online radio, or a separator
// line between groups of them), as the backend stores it and the page shows it.
//==============================================================================

export interface StreamEntry {
  id: number;
  kind: 'stream' | 'separator';
  /**
   * Empty for a separator.
   */
  name: string;
  /**
   * The stream's http(s) address; empty for a separator.
   */
  url: string;
  /**
   * The radio's web site (an http(s) address), opened by "Go to site"; empty
   * when none.
   */
  site: string;
  /**
   * When its image was set (ms), or null if it has none (the Streams list then
   * offers no "Remove image").
   */
  imageVersion: number | null;
}

/**
 * Whether `url` is an address a stream can be played from (http or https).
 */
export function isStreamUrl(url: string): boolean {
  try {
    const u = new URL(url.trim());
    return (u.protocol === 'http:' || u.protocol === 'https:') && !!u.hostname;
  } catch {
    return false;
  }
}
