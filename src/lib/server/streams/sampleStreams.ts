// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// sampleStreams.ts - the example radios a fresh install starts with in its
// Streams list (streamsService.seedSampleStreamsOnce adds them once, to an
// empty list). Listed in the order they show, top first.
//
// An image is a small WebP next to this file (at most 600 px, like the ones
// "Set image..." stores), bundled into the server code by Vite (`?inline` = a
// data: URL), so nothing has to ship beside the app.
//==============================================================================

import defConRadioImage from './samples/def-con-radio.webp?inline';
import droneZoneImage from './samples/drone-zone.webp?inline';
import radioParadiseImage from './samples/radio-paradise.webp?inline';

/**
 * One example radio: its name, address, optional web site and optional image
 * (a data: URL).
 */
export interface SampleStream {
  name: string;
  url: string;
  site: string;
  image?: string;
}

export const SAMPLE_STREAMS: SampleStream[] = [
  {
    name: 'Drone Zone',
    url: 'https://somafm.com/dronezone256.pls',
    site: 'https://somafm.com/dronezone/songhistory.html',
    image: droneZoneImage,
  },
  {
    name: 'Def Con radio',
    url: 'https://somafm.com/defcon256.pls',
    site: 'https://somafm.com/defcon/songhistory.html',
    image: defConRadioImage,
  },
  {
    name: 'Radio Paradise',
    url: 'http://stream.radioparadise.com/mp3-192',
    site: 'https://radioparadise.com/listen/channels/main-mix',
    image: radioParadiseImage,
  },
];

/**
 * A data: URL's bytes and type (e.g. image/webp), or null if it is not one.
 */
export function decodeDataUrl(url: string): { data: Uint8Array; type: string } | null {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(url);
  return m ? { data: Buffer.from(m[2], 'base64'), type: m[1] } : null;
}
