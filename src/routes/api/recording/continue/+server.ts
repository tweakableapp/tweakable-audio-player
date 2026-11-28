// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// /api/recording/continue - "Continue recording?" answered yes: the recording
// goes on for another 30 minutes (see recorder.ts).
//   POST   -> the status
//==============================================================================

import { json } from '@sveltejs/kit';
import { continueRecording } from '$lib/server/recording/recorder';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = () => json(continueRecording());
