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
import type { Label } from '../../common/i18n';
import type { InfoRow, ItemInfo } from '../../common/playlist';
import type { ContextServer } from '../context';
import { findId3, hasId3 } from './id3';
import { getItem } from './playlistRepository';
import { repairUtf8 } from './tagText';
import { getStream } from '../streams/streamsRepository';

/**
 * The usual ID3v2 frames' names, in each language. Others show their 4-letter
 * id alone.
 */
const ID3_FRAMES: Record<string, Label> = {
  TIT1: { en: 'Grouping', fr: 'Regroupement', de: 'Gruppierung', es: 'Agrupación', ja: 'グループ' },
  TIT2: { en: 'Title', fr: 'Titre', de: 'Titel', es: 'Título', ja: 'タイトル' },
  TIT3: { en: 'Subtitle', fr: 'Sous-titre', de: 'Untertitel', es: 'Subtítulo', ja: 'サブタイトル' },
  TPE1: { en: 'Artist', fr: 'Artiste', de: 'Interpret', es: 'Artista', ja: 'アーティスト' },
  TPE2: {
    en: 'Album artist',
    fr: "Artiste de l'album",
    de: 'Album-Interpret',
    es: 'Artista del álbum',
    ja: 'アルバムアーティスト',
  },
  TPE3: { en: 'Conductor', fr: 'Chef d’orchestre', de: 'Dirigent', es: 'Director', ja: '指揮者' },
  TPE4: {
    en: 'Remixed by',
    fr: 'Remixé par',
    de: 'Remix von',
    es: 'Remezclado por',
    ja: 'リミックス',
  },
  TALB: { en: 'Album', fr: 'Album', de: 'Album', es: 'Álbum', ja: 'アルバム' },
  TRCK: { en: 'Track', fr: 'Piste', de: 'Titelnummer', es: 'Pista', ja: 'トラック' },
  TPOS: { en: 'Disc', fr: 'Disque', de: 'Disc-Nummer', es: 'Disco', ja: 'ディスク' },
  TYER: { en: 'Year', fr: 'Année', de: 'Jahr', es: 'Año', ja: '年' },
  TDRC: { en: 'Date', fr: 'Date', de: 'Datum', es: 'Fecha', ja: '日付' },
  TDOR: {
    en: 'Original date',
    fr: 'Date originale',
    de: 'Originaldatum',
    es: 'Fecha original',
    ja: 'オリジナルのリリース日',
  },
  TORY: {
    en: 'Original year',
    fr: 'Année originale',
    de: 'Originaljahr',
    es: 'Año original',
    ja: 'オリジナルのリリース年',
  },
  TCON: { en: 'Genre', fr: 'Genre', de: 'Genre', es: 'Género', ja: 'ジャンル' },
  TCOM: { en: 'Composer', fr: 'Compositeur', de: 'Komponist', es: 'Compositor', ja: '作曲者' },
  TEXT: { en: 'Lyricist', fr: 'Parolier', de: 'Texter', es: 'Letrista', ja: '作詞者' },
  TBPM: { en: 'BPM', fr: 'BPM', de: 'BPM', es: 'BPM', ja: 'BPM' },
  TKEY: { en: 'Key', fr: 'Tonalité', de: 'Tonart', es: 'Tonalidad', ja: 'キー' },
  TLEN: {
    en: 'Length (ms)',
    fr: 'Durée (ms)',
    de: 'Länge (ms)',
    es: 'Duración (ms)',
    ja: '長さ（ms）',
  },
  TLAN: { en: 'Language', fr: 'Langue', de: 'Sprache', es: 'Idioma', ja: '言語' },
  TPUB: { en: 'Publisher', fr: 'Éditeur', de: 'Verlag', es: 'Editor', ja: '発行元' },
  TCOP: { en: 'Copyright', fr: 'Copyright', de: 'Copyright', es: 'Copyright', ja: '著作権' },
  TENC: {
    en: 'Encoded by',
    fr: 'Encodé par',
    de: 'Kodiert von',
    es: 'Codificado por',
    ja: 'エンコード者',
  },
  TSSE: {
    en: 'Encoder settings',
    fr: "Réglages de l'encodeur",
    de: 'Encoder-Einstellungen',
    es: 'Ajustes del codificador',
    ja: 'エンコーダー設定',
  },
  TSRC: { en: 'ISRC', fr: 'ISRC', de: 'ISRC', es: 'ISRC', ja: 'ISRC' },
  TMED: { en: 'Media', fr: 'Support', de: 'Medium', es: 'Soporte', ja: 'メディア' },
  TCMP: {
    en: 'Compilation',
    fr: 'Compilation',
    de: 'Kompilation',
    es: 'Recopilatorio',
    ja: 'コンピレーション',
  },
  TSOA: {
    en: 'Album sort',
    fr: "Tri de l'album",
    de: 'Albumsortierung',
    es: 'Álbum (para ordenar)',
    ja: '並べ替え用アルバム',
  },
  TSOP: {
    en: 'Artist sort',
    fr: "Tri de l'artiste",
    de: 'Interpretsortierung',
    es: 'Artista (para ordenar)',
    ja: '並べ替え用アーティスト',
  },
  TSOT: {
    en: 'Title sort',
    fr: 'Tri du titre',
    de: 'Titelsortierung',
    es: 'Título para ordenar',
    ja: '並べ替え用タイトル',
  },
  COMM: { en: 'Comment', fr: 'Commentaire', de: 'Kommentar', es: 'Comentario', ja: 'コメント' },
  USLT: { en: 'Lyrics', fr: 'Paroles', de: 'Liedtext', es: 'Letra', ja: '歌詞' },
  APIC: { en: 'Picture', fr: 'Image', de: 'Bild', es: 'Imagen', ja: '画像' },
  PRIV: {
    en: 'Private data',
    fr: 'Données privées',
    de: 'Private Daten',
    es: 'Datos privados',
    ja: 'プライベートデータ',
  },
  POPM: { en: 'Rating', fr: 'Note', de: 'Bewertung', es: 'Valoración', ja: '評価' },
  PCNT: {
    en: 'Play count',
    fr: 'Nombre de lectures',
    de: 'Wiedergabezähler',
    es: 'Reproducciones',
    ja: '再生回数',
  },
  UFID: {
    en: 'Unique file id',
    fr: 'Identifiant unique',
    de: 'Eindeutige Datei-ID',
    es: 'Identificador único de archivo',
    ja: '一意のファイルID',
  },
  TXXX: {
    en: 'User text',
    fr: 'Texte libre',
    de: 'Benutzerdefinierter Text',
    es: 'Texto personalizado',
    ja: 'ユーザーテキスト',
  },
  WXXX: {
    en: 'User link',
    fr: 'Lien libre',
    de: 'Benutzerdefinierter Link',
    es: 'Enlace personalizado',
    ja: 'ユーザーリンク',
  },
  WOAR: {
    en: 'Artist web page',
    fr: "Page web de l'artiste",
    de: 'Webseite des Interpreten',
    es: 'Página web del artista',
    ja: 'アーティストのWebページ',
  },
  WCOM: {
    en: 'Purchase page',
    fr: "Page d'achat",
    de: 'Kaufseite',
    es: 'Página de compra',
    ja: '購入ページ',
  },
};

/**
 * A size for people, in the language's units and decimal mark (French "o",
 * "Ko", "Mo"; "1,5 MB" in German and Spanish).
 */
function size(context: ContextServer, bytes: number): string {
  if (bytes < 1024)
    return context.t(`${bytes} B`, `${bytes} o`, `${bytes} B`, `${bytes} B`, `${bytes} B`);
  if (bytes < 1024 * 1024) {
    const kb = Math.round(bytes / 1024);
    return context.t(`${kb} KB`, `${kb} Ko`, `${kb} KB`, `${kb} KB`, `${kb} KB`);
  }
  const mb = new Intl.NumberFormat(context.getCurrentLang(), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(bytes / 1024 / 1024);
  return context.t(`${mb} MB`, `${mb} Mo`, `${mb} MB`, `${mb} MB`, `${mb} MB`);
}

/**
 * A tag's value as text: binary data summed up, objects (comment, picture...)
 * as their text.
 */
export function valueText(context: ContextServer, value: unknown): string {
  if (value == null) return '';
  if (value instanceof Uint8Array) {
    const bytes = size(context, value.length);
    return context.t(
      `${bytes} (binary)`,
      `${bytes} (binaire)`,
      `${bytes} (binär)`,
      `${bytes} (binario)`,
      `${bytes}（バイナリ）`,
    );
  }
  // A list joins as the language lists (Japanese with 、).
  const comma = context.t(', ', ', ', ', ', ', ', '、');
  if (Array.isArray(value)) return value.map((v) => valueText(context, v)).join(comma);
  if (typeof value !== 'object') return String(value);
  const v = value as Record<string, unknown>;
  // A picture (APIC / METADATA_BLOCK_PICTURE / covr): its format, size and
  // description.
  if (v.data instanceof Uint8Array && typeof v.format === 'string') {
    return [v.format, size(context, v.data.length), v.type, v.description]
      .filter(Boolean)
      .join(comma);
  }
  // A comment / lyrics frame: its text (with its description, if any).
  if (typeof v.text === 'string') {
    if (!v.description) return v.text;
    return context.t(
      `${v.description}: ${v.text}`,
      `${v.description} : ${v.text}`,
      `${v.description}: ${v.text}`,
      `${v.description}: ${v.text}`,
      `${v.description}：${v.text}`,
    );
  }
  // A private frame: who it belongs to, and how big.
  if (typeof v.owner_identifier === 'string') {
    const owner = v.owner_identifier;
    if (!(v.data instanceof Uint8Array)) return owner;
    const bytes = size(context, v.data.length);
    return context.t(
      `${owner} (${bytes})`,
      `${owner} (${bytes})`,
      `${owner} (${bytes})`,
      `${owner} (${bytes})`,
      `${owner}（${bytes}）`,
    );
  }
  // Anything else: its fields, binary ones summed up, cut short if long.
  const text = JSON.stringify(v, (_k, x) =>
    x instanceof Uint8Array
      ? `<${size(context, x.length)}>`
      : typeof x === 'bigint'
        ? String(x)
        : x,
  );
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}

/**
 * A tag's label: the ID3 frame's name and id ("Title (TIT2)"), else its id as
 * stored.
 */
export function tagLabel(context: ContextServer, type: string, id: string): string {
  if (!type.startsWith('ID3v2')) return id;
  // music-metadata names user frames "TXXX:<description>": show the
  // description.
  const [frame, ...rest] = id.split(':');
  const name = ID3_FRAMES[frame];
  const desc = rest.join(':');
  if (!name) return id;
  if (desc) {
    return context.t(
      `${name.en} - ${desc} (${frame})`,
      `${name.fr} - ${desc} (${frame})`,
      `${name.de} - ${desc} (${frame})`,
      `${name.es} - ${desc} (${frame})`,
      `${name.ja}：${desc}（${frame}）`,
    );
  }
  return context.t(
    `${name.en} (${frame})`,
    `${name.fr} (${frame})`,
    `${name.de} (${frame})`,
    `${name.es} (${frame})`,
    `${name.ja}（${frame}）`,
  );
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
      { label: t('Name', 'Nom', 'Name', 'Nombre', '名前'), value: item.title },
      { label: t('Address', 'Adresse', 'Adresse', 'Dirección', 'アドレス'), value: item.source },
    ];
    const site = item.streamId ? (await getStream(context, item.streamId))?.site : '';
    if (site)
      general.push({
        label: t('Site', 'Site', 'Website', 'Sitio', 'サイト'),
        value: site,
        link: site,
      });
    return { general, tags: [], removableId3: false };
  }

  const general: InfoRow[] = [
    { label: t('File', 'Fichier', 'Datei', 'Archivo', 'ファイル'), value: item.source },
  ];
  try {
    const st = await stat(item.source);
    general.push(
      { label: t('Size', 'Taille', 'Größe', 'Tamaño', 'サイズ'), value: size(context, st.size) },
      {
        label: t('Modified', 'Modifié', 'Geändert', 'Modificado', '更新日時'),
        // The date in the app's language.
        value: st.mtime.toLocaleString(context.getCurrentLang()),
      },
    );
  } catch {
    general.push({
      label: t('Status', 'État', 'Status', 'Estado', '状態'),
      value: t(
        'File not found (moved or deleted?)',
        'Fichier introuvable (déplacé ou supprimé ?)',
        'Datei nicht gefunden (verschoben oder gelöscht?)',
        'Archivo no encontrado (¿se movió o se eliminó?)',
        'ファイルが見つかりません（移動または削除された可能性があります）',
      ),
    });
    return { general, tags: [], removableId3: false };
  }

  const tags: ItemInfo['tags'] = [];
  try {
    const { format, native } = await parseFile(item.source, { duration: false });
    const add = (label: string, value: unknown) => {
      if (value != null && value !== '') general.push({ label, value: String(value) });
    };
    add(
      t('Format', 'Format', 'Format', 'Formato', 'フォーマット'),
      [format.container, format.codec].filter(Boolean).join(' / '),
    );
    add(
      t(
        'Codec profile',
        'Profil du codec',
        'Codec-Profil',
        'Perfil del códec',
        'コーデックプロファイル',
      ),
      format.codecProfile,
    );
    add(
      t('Duration', 'Durée', 'Dauer', 'Duración', '再生時間'),
      formatTime(format.duration ?? item.duration),
    );
    add(
      t('Bitrate', 'Débit', 'Bitrate', 'Tasa de bits', 'ビットレート'),
      format.bitrate ? `${Math.round(format.bitrate / 1000)} kbit/s` : '',
    );
    add(
      t(
        'Sample rate',
        "Fréquence d'échantillonnage",
        'Abtastrate',
        'Frecuencia de muestreo',
        'サンプルレート',
      ),
      format.sampleRate ? `${format.sampleRate} Hz` : '',
    );
    add(
      t(
        'Bits per sample',
        'Bits par échantillon',
        'Bits pro Sample',
        'Bits por muestra',
        '量子化ビット数',
      ),
      format.bitsPerSample,
    );
    add(t('Channels', 'Canaux', 'Kanäle', 'Canales', 'チャンネル数'), format.numberOfChannels);
    if (format.lossless != null) {
      add(
        t('Lossless', 'Sans perte', 'Verlustfrei', 'Sin pérdida', 'ロスレス'),
        format.lossless
          ? t('Yes', 'Oui', 'Ja', 'Sí', 'はい')
          : t('No', 'Non', 'Nein', 'No', 'いいえ'),
      );
    }
    add(t('Encoder', 'Encodeur', 'Encoder', 'Codificador', 'エンコーダー'), format.tool);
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
      label: t('Status', 'État', 'Status', 'Estado', '状態'),
      value: t(
        'Its format and tags could not be read.',
        'Son format et ses tags sont illisibles.',
        'Format und Tags konnten nicht gelesen werden.',
        'No se pudieron leer su formato ni sus etiquetas.',
        'フォーマットとタグを読み取れませんでした。',
      ),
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
