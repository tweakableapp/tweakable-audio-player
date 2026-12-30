// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/playlist/<id>/info - everything known about a playlist item, for its
// Info dialog: the file (or stream), its audio format and its tags (see
// itemInfo.ts); 404 if it is not in the playlist.
//==============================================================================

import { error, json } from '@sveltejs/kit';
import { ContextServer } from '$lib/server/context';
import { getItemInfo } from '$lib/server/playlist/itemInfo';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, params }) => {
  const context = ContextServer.createBasic(url.searchParams.get('lang') ?? 'en');
  const info = await getItemInfo(context, Number(params.id));
  if (!info)
    throw error(
      404,
      context.t(
        'Unknown item',
        'Élément inconnu',
        'Unbekanntes Element',
        'Elemento desconocido',
        '項目が見つかりません',
      ),
    );
  return json(info);
};
