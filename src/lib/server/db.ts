// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// db.ts - the app's own SQLite database (data.db), on node:sqlite.
//
// The app's database, owned by the app and reshaped with the assistant -
// distinct from the core's own core.db. node:sqlite is built into the bundled
// node, so there is no native module to rebuild.
//
// data.db lives in the app folder, so the whole app - code + data - stays one
// movable folder. The app's main process (electron/main.cjs) starts this server
// with TWEAKABLE_APP_DIR, which the core sets to the app folder. Without it
// (`vite preview`, a bare `node build`, a run without the core), the working
// directory is used.
//
// getDbClient(context) is the single choke point every query goes through: the
// transaction's connection inside runInTransaction, the shared one otherwise
// (dbUtils.ts takes care of the turns).
//==============================================================================

import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import type { ContextServer } from './context';

let db: DatabaseSync | null = null;

/**
 * Numbered, forward-only migrations, each run once in order and recorded in
 * _migrations. A new migration takes the next id. This one holds the whole
 * schema under id 8: earlier versions of the app built the same schema in eight
 * migrations (ids 1 to 8), so a database they created applies nothing.
 */
const MIGRATIONS = [
  {
    id: 8,
    name: 'initial_schema',
    sql: `
      -- Small app state as key -> text value: the UI layout (JSON), the language, the aurora switch,
      -- the recording folder, what was playing (JSON) and the volume (JSON). Kept here rather than in
      -- localStorage, which is keyed by origin and the app gets a fresh loopback port at each launch.
      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      -- The Streams list (left panel), in display order (position, may go negative: a new entry goes
      -- first): online radios ('stream': a name, an http(s) url, an optional web site, '' when none)
      -- and separator lines between groups of them ('separator'). A stream's own image (Set image...),
      -- shown as the album art while it plays: its bytes, type (image/webp...) and when it was set
      -- (epoch ms, also used to refresh the page's copy).
      CREATE TABLE streams (
        id INTEGER PRIMARY KEY,
        position INTEGER NOT NULL,
        kind TEXT NOT NULL DEFAULT 'stream',
        name TEXT NOT NULL DEFAULT '',
        url TEXT NOT NULL DEFAULT '',
        image BLOB,
        image_type TEXT,
        image_at INTEGER,
        site TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX streams_position ON streams (position);

      -- The playlist, in play order (position). kind 'track' (source = the file's absolute path) or
      -- 'stream' (source = its URL; stream_id = the Streams entry it came from, for its image). The tags
      -- are read once when an item is added; duration (seconds) may be NULL until the track is played.
      -- AUTOINCREMENT: an id is never given again - Chromium's media loader keeps
      -- /api/playlist/<id>/audio in memory by URL, so a reused id would play the song that had it before.
      CREATE TABLE playlist_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        position INTEGER NOT NULL,
        kind TEXT NOT NULL DEFAULT 'track',
        source TEXT NOT NULL,
        title TEXT NOT NULL,
        artist TEXT NOT NULL DEFAULT '',
        album TEXT NOT NULL DEFAULT '',
        duration REAL,
        stream_id INTEGER REFERENCES streams (id) ON DELETE SET NULL
      );
      CREATE INDEX playlist_items_position ON playlist_items (position);
    `,
  },
];

/**
 * The app folder that holds data.db: TWEAKABLE_APP_DIR (set by the core), else
 * the working directory (a run without the core starts the server from the app
 * folder).
 */
function appDataDir(): string {
  return process.env.TWEAKABLE_APP_DIR || process.cwd();
}

/**
 * Open the database and run pending migrations. Lazily called on first query.
 */
function open(): DatabaseSync {
  const file = path.join(appDataDir(), 'data.db');
  const database = new DatabaseSync(file);
  // busy_timeout: another process may hold the file's write lock for a moment
  // (a second copy of the app, a backup tool): wait up to 5 s for it instead of
  // failing at once with "database is locked" (node:sqlite's default timeout is
  // 0). It is what lets BEGIN IMMEDIATE wait its turn (dbUtils.ts).
  database.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  runMigrations(database);
  return database;
}

/**
 * The db connection to use for a query: the transaction's inside
 * runInTransaction(), otherwise the shared one (opened, and migrated, on first
 * use).
 */
export function getDbClient(context: ContextServer): DatabaseSync {
  const tx = context.getTransactionalDbClient();
  if (tx) return tx;
  if (!db) db = open();
  return db;
}

/**
 * Close the shared connection (the next query opens it again). For tests that
 * delete their throwaway database folder afterwards: Windows refuses to delete
 * a file that is still open.
 */
export function closeDb(): void {
  db?.close();
  db = null;
}

/**
 * Apply any migrations whose id is newer than the last one recorded.
 */
function runMigrations(database: DatabaseSync): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);
  const row = database.prepare('SELECT MAX(id) AS max FROM _migrations').get() as {
    max: number | null;
  } | null;
  const current = row?.max ?? 0;
  for (const migration of MIGRATIONS) {
    if (migration.id <= current) continue;
    database.exec('BEGIN');
    try {
      database.exec(migration.sql);
      database
        .prepare('INSERT INTO _migrations (id, name, applied_at) VALUES (?, ?, ?)')
        .run(migration.id, migration.name, Date.now());
      database.exec('COMMIT');
    } catch (err) {
      try {
        database.exec('ROLLBACK');
      } catch {
        // Nothing to roll back - surface the original error.
      }
      throw err;
    }
  }
}
