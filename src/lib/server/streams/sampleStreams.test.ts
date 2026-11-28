// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// Unit tests for the example radios of a fresh install
// (streamsService.seedSampleStreamsOnce), against a THROWAWAY database
// (TWEAKABLE_APP_DIR points at a temp folder, where db.ts creates data.db).
//==============================================================================

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ContextServer } from '../context';
import { closeDb } from '../db';
import { getSetting, upsertSetting } from '../settings/settingsRepository';
import { addStream, listStreams, removeStream, seedSampleStreamsOnce } from './streamsService';
import { getStreamImage } from './streamsRepository';
import { SAMPLE_STREAMS } from './sampleStreams';

let tmpDir: string;
const context = ContextServer.createBasic('en');

beforeAll(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'tweakable-app-unit-'));
  process.env.TWEAKABLE_APP_DIR = tmpDir;
});

afterAll(() => {
  closeDb(); // Windows cannot delete the folder while data.db is still open
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('seedSampleStreamsOnce', () => {
  it('fills an empty Streams list with the examples, in order, with their images', async () => {
    await seedSampleStreamsOnce(context);
    const streams = await listStreams(context);
    expect(streams.map((s) => [s.name, s.url, s.site])).toEqual(
      SAMPLE_STREAMS.map((s) => [s.name, s.url, s.site]),
    );
    for (const [i, sample] of SAMPLE_STREAMS.entries()) {
      const image = await getStreamImage(context, streams[i].id);
      if (sample.image) {
        expect(image?.type).toBe('image/webp');
        expect(image?.data.length).toBeGreaterThan(1000);
      } else {
        expect(image).toBeNull();
      }
    }
  });

  it('adds them once only, and a deleted one does not come back', async () => {
    await seedSampleStreamsOnce(context);
    expect(await listStreams(context)).toHaveLength(SAMPLE_STREAMS.length);
    for (const s of await listStreams(context)) await removeStream(context, s.id);
    await seedSampleStreamsOnce(context);
    expect(await listStreams(context)).toHaveLength(0);
  });

  it('leaves a list already in use as it is (and is then done)', async () => {
    await addStream(context, { kind: 'stream', name: 'Mine', url: 'https://example.com/live' });
    await upsertSetting(context, 'sampleStreamsSeeded', ''); // as if never offered
    await seedSampleStreamsOnce(context);
    expect((await listStreams(context)).map((s) => s.name)).toEqual(['Mine']);
    expect(await getSetting(context, 'sampleStreamsSeeded')).toBe('1');
  });
});
