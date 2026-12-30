// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/recording - recording the online stream being played to a file (see
// recorder.ts).
//   GET                    -> the status, with the recording folder:
//                             { ...status, folder }
//   POST { itemId, try, title? }
//                          -> start recording playlist item `itemId` (an online
//                             stream), from the same address the player plays
//                             (?try=N of /api/playlist/<id>/stream).
//                             The file is named after `title` (what the player
//                             shows the radio is playing, "Artist - Title");
//                             without one, it is asked of the stream (a few
//                             seconds at most), else the stream's name is used.
//   DELETE                 -> stop it
// Each answers with the status (see RecordingStatus).
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { getItem } from '$lib/server/playlist/playlistService';
import { streamCandidates } from '$lib/server/streams/streamResolver';
import { nowPlaying } from '$lib/server/streams/icyMetadata';
import { getRecordingFolder } from '$lib/server/settings/settingsService';
import { recordingStatus, startRecording, stopRecording } from '$lib/server/recording/recorder';
import type { RequestHandler } from './$types';

const contextFrom = (url: URL) => ContextServer.createBasic(url.searchParams.get('lang') ?? 'en');

/**
 * How long to wait for the stream's in-stream title before naming the file
 * after the stream.
 */
const TITLE_WAIT_MS = 3000;

/**
 * The track being played ("Artist - Title"): the one the page knows, else asked
 * of the stream.
 */
async function trackTitle(known: unknown, url: string): Promise<string> {
  if (typeof known === 'string' && known.trim()) return known.trim();
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), TITLE_WAIT_MS));
  return ((await Promise.race([nowPlaying(url).catch(() => null), timeout])) ?? '').trim();
}

const withFolder = async (context: ContextServer, status: object) => ({
  ...status,
  folder: await getRecordingFolder(context),
});

export const GET: RequestHandler = async ({ url }) => {
  return json(await withFolder(contextFrom(url), recordingStatus()));
};

export const POST: RequestHandler = async ({ url, request }) => {
  const context = contextFrom(url);
  const body = await request.json().catch(() => null);
  const item = await getItem(context, Number(body?.itemId));
  if (!item || item.kind !== 'stream') {
    throw error(
      404,
      context.t(
        'This stream is no longer in the playlist.',
        "Ce flux n'est plus dans la liste de lecture.",
        'Dieser Stream ist nicht mehr in der Wiedergabeliste.',
        'Esta emisora ya no está en la lista de reproducción.',
        'このストリームはもうプレイリストにありません。',
      ),
    );
  }
  try {
    const n = Math.max(0, Number(body?.try) || 0);
    const target = (await streamCandidates(item.source))[n];
    if (!target) {
      throw new Error(
        context.t(
          'This stream has no address to record.',
          "Ce flux n'a pas d'adresse à enregistrer.",
          'Dieser Stream hat keine Adresse zum Aufnehmen.',
          'Esta emisora no tiene ninguna dirección que grabar.',
          'このストリームには録音するアドレスがありません。',
        ),
      );
    }
    const status = await startRecording(context, {
      itemId: item.id,
      url: target,
      name: (await trackTitle(body?.title, target)) || item.title,
      folder: await getRecordingFolder(context),
    });
    return json(await withFolder(context, status));
  } catch (err) {
    throw error(400, err instanceof Error ? err.message : 'Bad request');
  }
};

export const DELETE: RequestHandler = async ({ url }) => {
  return json(await withFolder(contextFrom(url), stopRecording()));
};
