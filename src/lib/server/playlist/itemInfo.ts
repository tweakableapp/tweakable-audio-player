// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// itemInfo.ts - what the playlist's Info dialog shows about an item
// (/api/playlist/<id>/info).
//
// A track: its file (path, size, date), its audio format (codec, duration,
// bitrate...), then every tag in it, by kind (ID3v2.x, ID3v1, Vorbis comments,
// APE, iTunes...), as music-metadata reads them ("native" tags: each frame /
// field as stored, not just the common title / artist / album), text a tagger
// wrote as UTF-8 into a Latin-1 field repaired (tagText.ts).
// The usual ID3 frames get a readable name ("Title (TIT2)"). Binary values (a
// picture, a private frame) are summed up ("image/jpeg, 48 KB"), not dumped.
// An online stream: its name, address and web site (from the Streams list, if
// it has one and is still there).
//==============================================================================

import { stat } from 'node:fs/promises';
import { parseFile } from 'music-metadata';
import { formatTime } from '../../common/audio';
import type { InfoRow, ItemInfo } from '../../common/playlist';
import type { ContextServer } from '../context';
import { findId3, hasId3 } from './id3';
import { getItem } from './playlistRepository';
import { repairUtf8 } from './tagText';
import { getStream } from '../streams/streamsRepository';

/**
 * The usual ID3v2 frames' names (English, French). Others show their 4-letter
 * id alone.
 */
const ID3_FRAMES: Record<string, [string, string]> = {
  TIT1: ['Grouping', 'Regroupement'],
  TIT2: ['Title', 'Titre'],
  TIT3: ['Subtitle', 'Sous-titre'],
  TPE1: ['Artist', 'Artiste'],
  TPE2: ['Album artist', "Artiste de l'album"],
  TPE3: ['Conductor', 'Chef d’orchestre'],
  TPE4: ['Remixed by', 'Remixé par'],
  TALB: ['Album', 'Album'],
  TRCK: ['Track', 'Piste'],
  TPOS: ['Disc', 'Disque'],
  TYER: ['Year', 'Année'],
  TDRC: ['Date', 'Date'],
  TDOR: ['Original date', 'Date originale'],
  TORY: ['Original year', 'Année originale'],
  TCON: ['Genre', 'Genre'],
  TCOM: ['Composer', 'Compositeur'],
  TEXT: ['Lyricist', 'Parolier'],
  TBPM: ['BPM', 'BPM'],
  TKEY: ['Key', 'Tonalité'],
  TLEN: ['Length (ms)', 'Durée (ms)'],
  TLAN: ['Language', 'Langue'],
  TPUB: ['Publisher', 'Éditeur'],
  TCOP: ['Copyright', 'Copyright'],
  TENC: ['Encoded by', 'Encodé par'],
  TSSE: ['Encoder settings', "Réglages de l'encodeur"],
  TSRC: ['ISRC', 'ISRC'],
  TMED: ['Media', 'Support'],
  TCMP: ['Compilation', 'Compilation'],
  TSOA: ['Album sort', "Tri de l'album"],
  TSOP: ['Artist sort', "Tri de l'artiste"],
  TSOT: ['Title sort', 'Tri du titre'],
  COMM: ['Comment', 'Commentaire'],
  USLT: ['Lyrics', 'Paroles'],
  APIC: ['Picture', 'Image'],
  PRIV: ['Private data', 'Données privées'],
  POPM: ['Rating', 'Note'],
  PCNT: ['Play count', 'Nombre de lectures'],
  UFID: ['Unique file id', 'Identifiant unique'],
  TXXX: ['User text', 'Texte libre'],
  WXXX: ['User link', 'Lien libre'],
  WOAR: ['Artist web page', "Page web de l'artiste"],
  WCOM: ['Purchase page', "Page d'achat"],
};

const size = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/**
 * A tag's value as text: binary data summed up, objects (comment, picture...)
 * as their text.
 */
function valueText(context: ContextServer, value: unknown): string {
  if (value == null) return '';
  if (value instanceof Uint8Array)
    return `${size(value.length)} (${context.t('binary', 'binaire')})`;
  if (Array.isArray(value)) return value.map((v) => valueText(context, v)).join(', ');
  if (typeof value !== 'object') return String(value);
  const v = value as Record<string, unknown>;
  // A picture (APIC / METADATA_BLOCK_PICTURE / covr): its format, size and
  // description.
  if (v.data instanceof Uint8Array && typeof v.format === 'string') {
    return [v.format, size(v.data.length), v.type, v.description].filter(Boolean).join(', ');
  }
  // A comment / lyrics frame: its text (with its description, if any).
  if (typeof v.text === 'string') return v.description ? `${v.description}: ${v.text}` : v.text;
  // A private frame: who it belongs to, and how big.
  if (typeof v.owner_identifier === 'string') {
    return `${v.owner_identifier}${v.data instanceof Uint8Array ? ` (${size(v.data.length)})` : ''}`;
  }
  // Anything else: its fields, binary ones summed up, cut short if long.
  const text = JSON.stringify(v, (_k, x) =>
    x instanceof Uint8Array ? `<${size(x.length)}>` : typeof x === 'bigint' ? String(x) : x,
  );
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}

/**
 * A tag's label: the ID3 frame's name and id ("Title (TIT2)"), else its id as
 * stored.
 */
function tagLabel(context: ContextServer, type: string, id: string): string {
  if (!type.startsWith('ID3v2')) return id;
  // music-metadata names user frames "TXXX:<description>": show the
  // description.
  const [frame, ...rest] = id.split(':');
  const name = ID3_FRAMES[frame];
  const desc = rest.join(':');
  if (!name) return id;
  return `${context.t(name[0], name[1])}${desc ? ` - ${desc}` : ''} (${frame})`;
}

/**
 * What the Info dialog shows about item `id`; null if it is not in the
 * playlist.
 */
export async function getItemInfo(context: ContextServer, id: number): Promise<ItemInfo | null> {
  const item = await getItem(context, id);
  if (!item) return null;
  const t = context.t.bind(context);
  if (item.kind === 'stream') {
    const general: InfoRow[] = [
      { label: t('Name', 'Nom'), value: item.title },
      { label: t('Address', 'Adresse'), value: item.source },
    ];
    const site = item.streamId ? (await getStream(context, item.streamId))?.site : '';
    if (site) general.push({ label: t('Site', 'Site'), value: site, link: site });
    return { general, tags: [], removableId3: false };
  }

  const general: InfoRow[] = [{ label: t('File', 'Fichier'), value: item.source }];
  try {
    const st = await stat(item.source);
    general.push(
      { label: t('Size', 'Taille'), value: size(st.size) },
      {
        label: t('Modified', 'Modifié'),
        value: st.mtime.toLocaleString(context.getCurrentLang() === 'fr' ? 'fr-FR' : 'en-US'),
      },
    );
  } catch {
    general.push({
      label: t('Status', 'État'),
      value: t('File not found (moved or deleted?)', 'Fichier introuvable (déplacé ou supprimé ?)'),
    });
    return { general, tags: [], removableId3: false };
  }

  const tags: ItemInfo['tags'] = [];
  try {
    const { format, native } = await parseFile(item.source, { duration: false });
    const add = (label: string, value: unknown) => {
      if (value != null && value !== '') general.push({ label, value: String(value) });
    };
    add(t('Format', 'Format'), [format.container, format.codec].filter(Boolean).join(' / '));
    add(t('Codec profile', 'Profil du codec'), format.codecProfile);
    add(t('Duration', 'Durée'), formatTime(format.duration ?? item.duration));
    add(t('Bitrate', 'Débit'), format.bitrate ? `${Math.round(format.bitrate / 1000)} kbit/s` : '');
    add(
      t('Sample rate', "Fréquence d'échantillonnage"),
      format.sampleRate ? `${format.sampleRate} Hz` : '',
    );
    add(t('Bits per sample', 'Bits par échantillon'), format.bitsPerSample);
    add(t('Channels', 'Canaux'), format.numberOfChannels);
    if (format.lossless != null) {
      add(t('Lossless', 'Sans perte'), format.lossless ? t('Yes', 'Oui') : t('No', 'Non'));
    }
    add(t('Encoder', 'Encodeur'), format.tool);
    for (const [type, list] of Object.entries(native)) {
      if (!list.length) continue;
      tags.push({
        type,
        rows: list.map((tag) => ({
          label: tagLabel(context, type, tag.id),
          value: repairUtf8(valueText(context, tag.value)),
        })),
      });
    }
  } catch {
    general.push({
      label: t('Status', 'État'),
      value: t('Its format and tags could not be read.', 'Son format et ses tags sont illisibles.'),
    });
  }

  let removableId3 = false;
  try {
    removableId3 = hasId3(await findId3(item.source));
  } catch {
    // Unreadable: nothing offered.
  }
  return { general, tags, removableId3 };
}
