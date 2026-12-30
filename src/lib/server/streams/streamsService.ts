// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// streamsService.ts - the Streams list: adding, editing, reordering and
// deleting online radios (and setting their images), and the separator lines
// that group them. A stream needs a name and an http(s) address; its web site
// (also http(s)) is optional. A fresh install starts with a few example radios
// (seedSampleStreamsOnce).
//==============================================================================

import { runInTransaction } from '../dbUtils';
import type { ContextServer } from '../context';
import { isStreamUrl } from '../../common/streams';
import { getSetting, upsertSetting } from '../settings/settingsRepository';
import { SAMPLE_STREAMS, decodeDataUrl } from './sampleStreams';
import {
  deleteStream,
  getStream,
  insertStream,
  listStreams,
  setStreamImage,
  setStreamPosition,
  updateStream,
  type StreamEntry,
} from './streamsRepository';

export type { StreamEntry };
export { getStream, listStreams };

/**
 * The image types a stream's image may be (the page sends WebP; the others are
 * accepted too).
 */
const IMAGE_TYPES = ['image/webp', 'image/png', 'image/jpeg', 'image/gif'];
/**
 * The page shrinks an image before sending it; this only stops an accidental
 * huge upload.
 */
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

/**
 * A stream's name, address and site, checked and trimmed; throws a readable
 * error if invalid.
 */
function cleanStream(
  context: ContextServer,
  body: any,
): { name: string; url: string; site: string } {
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const url = typeof body?.url === 'string' ? body.url.trim() : '';
  const site = typeof body?.site === 'string' ? body.site.trim() : '';
  if (!name)
    throw new Error(
      context.t(
        'The name is missing.',
        'Le nom est manquant.',
        'Der Name fehlt.',
        'Falta el nombre.',
        '名前が入力されていません。',
      ),
    );
  if (!isStreamUrl(url)) {
    throw new Error(
      context.t(
        'The URL must be a web address (http:// or https://).',
        "L'URL doit être une adresse web (http:// ou https://).",
        'Die URL muss eine Webadresse sein (http:// oder https://).',
        'La URL debe ser una dirección web (http:// o https://).',
        'URLはWebアドレス（http://またはhttps://）にしてください。',
      ),
    );
  }
  if (site && !isStreamUrl(site)) {
    throw new Error(
      context.t(
        'The site must be a web address (http:// or https://).',
        'Le site doit être une adresse web (http:// ou https://).',
        'Die Website muss eine Webadresse sein (http:// oder https://).',
        'El sitio debe ser una dirección web (http:// o https://).',
        'サイトはWebアドレス（http://またはhttps://）にしてください。',
      ),
    );
  }
  return { name, url, site };
}

/**
 * The settings key set once the example radios were offered.
 */
const SAMPLES_SEEDED_KEY = 'sampleStreamsSeeded';

/**
 * Add the example radios (SAMPLE_STREAMS) to the Streams list, ONCE: only into
 * an empty list (an app already in use keeps its list as it is), then never
 * again (a user who deletes them does not get them back). Runs on the home
 * page's load; one transaction, so two first loads cannot both add them.
 */
export async function seedSampleStreamsOnce(context: ContextServer): Promise<void> {
  if (await getSetting(context, SAMPLES_SEEDED_KEY)) return;
  await runInTransaction(context, async (ctx) => {
    if (await getSetting(ctx, SAMPLES_SEEDED_KEY)) return;
    if ((await listStreams(ctx)).length === 0) {
      // Each new entry goes on top: add the last one first.
      for (const sample of [...SAMPLE_STREAMS].reverse()) {
        const id = await insertStream(ctx, {
          kind: 'stream',
          name: sample.name,
          url: sample.url,
          site: sample.site,
        });
        const image = sample.image ? decodeDataUrl(sample.image) : null;
        if (image) await setStreamImage(ctx, id, image);
      }
    }
    await upsertSetting(ctx, SAMPLES_SEEDED_KEY, '1');
  });
}

/**
 * Add a stream ({ kind: 'stream', name, url, site? }) or a separator ({ kind:
 * 'separator' }), at the top.
 */
export async function addStream(context: ContextServer, body: any): Promise<StreamEntry[]> {
  const entry =
    body?.kind === 'separator'
      ? { kind: 'separator' as const, name: '', url: '', site: '' }
      : { kind: 'stream' as const, ...cleanStream(context, body) };
  await runInTransaction(context, (ctx) => insertStream(ctx, entry));
  return listStreams(context);
}

/**
 * Change a stream's name, address and site.
 */
export async function editStream(
  context: ContextServer,
  id: number,
  body: any,
): Promise<StreamEntry[]> {
  const stream = cleanStream(context, body);
  await runInTransaction(context, (ctx) => updateStream(ctx, id, stream));
  return listStreams(context);
}

/**
 * Set a stream's image (its bytes and type, e.g. image/webp).
 */
export async function setImage(
  context: ContextServer,
  id: number,
  data: Uint8Array,
  type: string,
): Promise<StreamEntry[]> {
  if (!IMAGE_TYPES.includes(type)) {
    throw new Error(
      context.t(
        'This is not a supported image.',
        "Ce n'est pas une image prise en charge.",
        'Das ist kein unterstütztes Bild.',
        'No es una imagen compatible.',
        'サポートされていない画像です。',
      ),
    );
  }
  if (!data.length || data.length > MAX_IMAGE_BYTES) {
    throw new Error(
      context.t(
        'The image is too large.',
        "L'image est trop grande.",
        'Das Bild ist zu groß.',
        'La imagen es demasiado grande.',
        '画像が大きすぎます。',
      ),
    );
  }
  await runInTransaction(context, (ctx) => setStreamImage(ctx, id, { data, type }));
  return listStreams(context);
}

/**
 * Remove a stream's image.
 */
export async function removeImage(context: ContextServer, id: number): Promise<StreamEntry[]> {
  await runInTransaction(context, (ctx) => setStreamImage(ctx, id, null));
  return listStreams(context);
}

/**
 * Put the entries in a new order (dragged in the list): `ids` is every entry's
 * id, in the new order. Refused unless it lists exactly the entries there are
 * (so a stale page can't lose one).
 */
export async function reorderStreams(context: ContextServer, ids: unknown): Promise<StreamEntry[]> {
  await runInTransaction(context, async (ctx) => {
    const current = (await listStreams(ctx)).map((s) => s.id);
    const valid =
      Array.isArray(ids) &&
      ids.length === current.length &&
      new Set(ids).size === ids.length &&
      ids.every((id) => current.includes(id));
    if (!valid) {
      throw new Error(
        context.t(
          'The streams changed meanwhile: try again.',
          'Les flux ont changé entre-temps : réessayez.',
          'Die Streams haben sich inzwischen geändert: Versuche es erneut.',
          'Las emisoras cambiaron mientras tanto: vuelve a intentarlo.',
          'その間にストリームが変更されました：もう一度試してください。',
        ),
      );
    }
    for (const [position, id] of (ids as number[]).entries()) {
      await setStreamPosition(ctx, id, position);
    }
  });
  return listStreams(context);
}

/**
 * Delete a stream or a separator.
 */
export async function removeStream(context: ContextServer, id: number): Promise<StreamEntry[]> {
  await runInTransaction(context, (ctx) => deleteStream(ctx, id));
  return listStreams(context);
}
