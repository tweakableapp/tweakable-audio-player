// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// recorder.ts - recording an online stream to a file (the Player's record
// button).
//
// The backend opens ITS OWN connection to the stream (the same address the
// player plays: for a .pls / .m3u link, the same N-th listed one) and writes
// the audio as it comes into a new file of the recording folder (Settings >
// Recording), named after what the radio says it is playing when the recording
// starts ("Artist - Title", its in-stream title) - else after the stream - and
// the start time: "<artist> - <title> - YYYY-MM-DD HH-MM-SS.mp3". No
// re-encoding: the file holds what the radio sends (MP3, AAC, Ogg...), and its
// extension follows the stream's content type. It does NOT ask for the
// in-stream titles (Icy-MetaData), so nothing but audio lands in the file.
//
// One recording at a time; starting another one stops the first.
//
// A guard against recording for hours without knowing it: every 30 minutes the
// page asks "Continue recording?" (askAt); unless it is answered
// (continueRecording) within a minute (stopsAt), the recording stops HERE, in
// the backend - so it also stops when the window is hidden or the page is
// closed.
//==============================================================================

import http from 'node:http';
import https from 'node:https';
import { createWriteStream, existsSync, type WriteStream } from 'node:fs';
import { mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import type { ContextServer } from '../context';

/**
 * How long a recording runs before "Continue recording?" is asked.
 */
const ASK_EVERY_MS = 30 * 60 * 1000;
/**
 * How long the question waits for an answer before the recording stops.
 */
const ANSWER_WITHIN_MS = 60 * 1000;
const CONNECT_TIMEOUT_MS = 10000;
const MAX_REDIRECTS = 5;

/**
 * Why a recording ended: stopped by the user, not continued in time, the stream
 * dropped, or the file could not be written.
 */
export type EndReason = 'user' | 'guard' | 'dropped' | 'disk';

export interface RecordingStatus {
  recording: boolean;
  /**
   * The playlist item (an online stream) being / last recorded.
   */
  itemId: number | null;
  /**
   * When it started (ms since 1970), while recording.
   */
  startedAt: number | null;
  /**
   * When "Continue recording?" is to be asked, and when it stops unless
   * continued.
   */
  askAt: number | null;
  stopsAt: number | null;
  /**
   * The file being written, or the last one written; '' if none yet.
   */
  file: string;
  bytes: number;
  /**
   * How the last recording ended (null while recording, or before any).
   */
  endReason: EndReason | null;
}

const IDLE: RecordingStatus = {
  recording: false,
  itemId: null,
  startedAt: null,
  askAt: null,
  stopsAt: null,
  file: '',
  bytes: 0,
  endReason: null,
};

interface Active {
  status: RecordingStatus;
  req: http.ClientRequest;
  res: http.IncomingMessage;
  out: WriteStream;
  timer?: ReturnType<typeof setTimeout>;
}

let active: Active | null = null;
let last: RecordingStatus = IDLE;
/**
 * Bumped by every start / stop, so a start still connecting when another one
 * (or a stop) comes in gives up.
 */
let generation = 0;

/**
 * The file extension for a stream's content type ('' if it is not audio).
 */
export function extensionFor(contentType: string | undefined, url: string): string {
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
  const known: Record<string, string> = {
    'audio/mpeg': '.mp3',
    'audio/mp3': '.mp3',
    'audio/aac': '.aac',
    'audio/aacp': '.aac',
    'audio/x-aac': '.aac',
    'audio/ogg': '.ogg',
    'application/ogg': '.ogg',
    'audio/opus': '.opus',
    'audio/flac': '.flac',
    'audio/x-flac': '.flac',
    'audio/webm': '.webm',
    'audio/mp4': '.m4a',
  };
  if (known[type]) return known[type];
  if (type.startsWith('text/') || type.includes('html') || type.includes('json')) return '';
  // No (or an unusual) type: the address's own extension, else a neutral one.
  const fromUrl = /\.(mp3|aac|ogg|opus|flac|m4a)$/i.exec(safePathname(url))?.[0];
  return fromUrl?.toLowerCase() ?? '.audio';
}

function safePathname(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

/**
 * "<name> - YYYY-MM-DD HH-MM-SS<ext>", with what file systems refuse in a name
 * replaced.
 */
export function fileNameFor(name: string, at: Date, ext: string): string {
  const clean =
    name
      // eslint-disable-next-line no-control-regex
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\.+/, '')
      .slice(0, 150) || 'Stream';
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())} ${p(at.getHours())}-${p(at.getMinutes())}-${p(at.getSeconds())}`;
  return `${clean} - ${stamp}${ext}`;
}

/**
 * Connect to the stream (following redirects); resolves with the response once
 * it starts.
 */
function connect(
  url: string,
  redirects = 0,
): Promise<{ req: http.ClientRequest; res: http.IncomingMessage }> {
  return new Promise((resolve, reject) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return reject(new Error('bad address'));
    }
    const lib = u.protocol === 'https:' ? https : u.protocol === 'http:' ? http : null;
    if (!lib) return reject(new Error('not http(s)'));
    const req = lib.get(u, { headers: { 'User-Agent': 'TweakableAudioPlayer/1.0' } }, (res) => {
      const status = res.statusCode ?? 0;
      const location = res.headers.location;
      if (status >= 300 && status < 400 && location && redirects < MAX_REDIRECTS) {
        res.resume();
        req.destroy();
        connect(new URL(location, u).toString(), redirects + 1).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        res.resume();
        req.destroy();
        reject(new Error(`HTTP ${status}`));
        return;
      }
      req.setTimeout(0); // connected: a live stream may pause a while, the "dropped" check is 'end'
      resolve({ req, res });
    });
    req.setTimeout(CONNECT_TIMEOUT_MS, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

/**
 * A path in `folder` for `name` that does not exist yet ("name (2).mp3"...).
 */
function freePath(folder: string, name: string): string {
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  let candidate = path.join(folder, name);
  for (let n = 2; existsSync(candidate); n++) candidate = path.join(folder, `${base} (${n})${ext}`);
  return candidate;
}

/**
 * The current recording, or how the last one ended.
 */
export function recordingStatus(): RecordingStatus {
  return active ? { ...active.status } : { ...last };
}

/**
 * Start recording the stream at `url` (playlist item `itemId`, named `name`)
 * into `folder`.
 * Stops a recording already running. Throws, with a message for the user, if
 * the folder is not set or can't be created, or the stream can't be reached or
 * is not audio.
 */
export async function startRecording(
  context: ContextServer,
  opts: { itemId: number; url: string; name: string; folder: string },
): Promise<RecordingStatus> {
  finish('user');
  const gen = ++generation;
  if (!opts.folder) {
    throw new Error(
      context.t(
        'Choose a recording folder in Settings first.',
        "Choisissez d'abord un dossier d'enregistrement dans les Paramètres.",
        'Wähle zuerst in den Einstellungen einen Aufnahmeordner.',
        'Primero elige una carpeta de grabaciones en Ajustes.',
        '先に設定で録音フォルダーを選んでください。',
      ),
    );
  }
  try {
    await mkdir(opts.folder, { recursive: true });
  } catch {
    throw new Error(
      context.t(
        `The recording folder can't be created: ${opts.folder}`,
        `Le dossier d'enregistrement ne peut pas être créé : ${opts.folder}`,
        `Der Aufnahmeordner kann nicht erstellt werden: ${opts.folder}`,
        `No se puede crear la carpeta de grabaciones: ${opts.folder}`,
        `録音フォルダーを作成できません：${opts.folder}`,
      ),
    );
  }

  let conn;
  try {
    conn = await connect(opts.url);
  } catch {
    throw new Error(
      context.t(
        'The stream could not be reached for recording.',
        "Le flux n'a pas pu être joint pour l'enregistrer.",
        'Der Stream war für die Aufnahme nicht erreichbar.',
        'No se pudo conectar con la emisora para grabarla.',
        '録音のためにストリームに接続できませんでした。',
      ),
    );
  }
  const { req, res } = conn;
  const ext = extensionFor(res.headers['content-type'], opts.url);
  if (gen !== generation || !ext) {
    req.destroy();
    if (gen !== generation) return recordingStatus(); // stopped / restarted meanwhile
    throw new Error(
      context.t(
        'This address does not send audio.',
        "Cette adresse n'envoie pas de l'audio.",
        'Diese Adresse sendet kein Audio.',
        'Esta dirección no envía audio.',
        'このアドレスからは音声が送られてきません。',
      ),
    );
  }

  const startedAt = Date.now();
  const file = freePath(opts.folder, fileNameFor(opts.name, new Date(startedAt), ext));
  const out = createWriteStream(file, { flags: 'wx' });
  const status: RecordingStatus = {
    recording: true,
    itemId: opts.itemId,
    startedAt,
    askAt: startedAt + ASK_EVERY_MS,
    stopsAt: startedAt + ASK_EVERY_MS + ANSWER_WITHIN_MS,
    file,
    bytes: 0,
    endReason: null,
  };
  const me: Active = { status, req, res, out };
  active = me;
  armGuard();

  res.on('data', (chunk: Buffer) => (status.bytes += chunk.length));
  res.on('end', () => active === me && finish('dropped'));
  res.on('error', () => active === me && finish('dropped'));
  req.on('error', () => active === me && finish('dropped'));
  out.on('error', () => active === me && finish('disk'));
  res.pipe(out);
  return recordingStatus();
}

/**
 * (Re)arm the stop at `stopsAt`, unless continued before.
 */
function armGuard() {
  if (!active) return;
  clearTimeout(active.timer);
  const me = active;
  active.timer = setTimeout(
    () => active === me && finish('guard'),
    Math.max(0, (active.status.stopsAt ?? 0) - Date.now()),
  );
}

/**
 * "Continue recording?" was answered yes: another 30 minutes.
 */
export function continueRecording(): RecordingStatus {
  if (active) {
    const now = Date.now();
    active.status.askAt = now + ASK_EVERY_MS;
    active.status.stopsAt = now + ASK_EVERY_MS + ANSWER_WITHIN_MS;
    armGuard();
  }
  return recordingStatus();
}

/**
 * Stop the recording (the file keeps what was recorded).
 */
export function stopRecording(): RecordingStatus {
  generation++; // a start still connecting gives up
  finish('user');
  return recordingStatus();
}

function finish(reason: EndReason) {
  const a = active;
  if (!a) return;
  active = null;
  clearTimeout(a.timer);
  a.res.unpipe(a.out);
  a.req.destroy();
  const { file, bytes } = a.status;
  // Nothing was received: don't leave an empty file behind.
  a.out.end(() => {
    if (bytes === 0) void unlink(file).catch(() => {});
  });
  last = {
    ...a.status,
    recording: false,
    startedAt: null,
    askAt: null,
    stopsAt: null,
    file: bytes ? file : '',
    endReason: reason,
  };
}
