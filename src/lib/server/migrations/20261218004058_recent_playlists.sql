-- SPDX-License-Identifier: LicenseRef-Tweakable
-- Copyright (c) Tweakable - https://tweakable.app/license
-- Recent playlists: a copy of the playlist taken each time it is replaced or
-- cleared after something in it was played, so it can be continued later where
-- it was left (the Playlist bar's "Recent" menu). Kept: the 10 latest.
-- signature = a hash of its items' kinds + sources, in order: the same list
-- saved again replaces its older copy. current_index = the item that was
-- playing (0-based), position = where in it (seconds), finished = 1 when the
-- last item had played to its end. saved_at = epoch ms.
CREATE TABLE recent_playlists (
  id INTEGER PRIMARY KEY,
  saved_at INTEGER NOT NULL,
  signature TEXT NOT NULL,
  current_index INTEGER NOT NULL DEFAULT 0,
  position REAL NOT NULL DEFAULT 0,
  finished INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX recent_playlists_saved_at ON recent_playlists (saved_at);
CREATE INDEX recent_playlists_signature ON recent_playlists (signature);

-- A recent playlist's items, in order (position), with the same columns as
-- playlist_items.
CREATE TABLE recent_playlist_items (
  recent_id INTEGER NOT NULL REFERENCES recent_playlists (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'track',
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT '',
  album TEXT NOT NULL DEFAULT '',
  duration REAL,
  stream_id INTEGER REFERENCES streams (id) ON DELETE SET NULL,
  PRIMARY KEY (recent_id, position)
);
