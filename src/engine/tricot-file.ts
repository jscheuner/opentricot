/**
 * Lecture et écriture du fichier `.tricot`.
 *
 * Conteneur ZIP :
 *   pattern.json   le modèle sémantique (voir `spec/pattern.schema.json`)
 *   meta.json      auteur, licence, fil, aiguilles, échantillon, mesures
 *   images/        photos et schéma de mesures
 *   LISEZMOI.txt   note pour qui ouvre l'archive à la main
 */

import type { Pattern, PatternMeta, TricotFile } from './types.js';
import { SCHEMA_VERSION } from './types.js';
import { createZip, readZip, type ZipEntry } from './zip.js';
import { randomId } from './id.js';

const README = `Ce fichier est un modèle de tricot au format ouvert « .tricot ».

C'est une archive ZIP :
  pattern.json  le modèle (parties, rangs, mailles) — source unique de vérité
  meta.json     auteur, licence, fil, aiguilles, échantillon
  images/       photos et schéma de mesures

Le diagramme, les explications rang par rang et le PDF sont générés depuis
pattern.json. Spécification et logiciel libres : OpenTricot.
`;

export interface ReadResult extends TricotFile {
  /** Fichiers inconnus conservés tels quels lors d'un réenregistrement. */
  extras?: Record<string, Uint8Array>;
}

/** Sérialise un modèle en archive `.tricot`. */
export async function writeTricot(file: TricotFile & { extras?: Record<string, Uint8Array> }): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const meta: PatternMeta = {
    ...file.meta,
    modified: new Date().toISOString().slice(0, 10),
  };
  const entries: ZipEntry[] = [
    { name: 'pattern.json', data: encoder.encode(JSON.stringify(file.pattern, null, 2)) },
    { name: 'meta.json', data: encoder.encode(JSON.stringify(meta, null, 2)) },
    { name: 'LISEZMOI.txt', data: encoder.encode(README) },
  ];
  for (const [name, data] of Object.entries(file.images ?? {})) {
    entries.push({ name: name.startsWith('images/') ? name : `images/${name}`, data });
  }
  for (const [name, data] of Object.entries(file.extras ?? {})) {
    entries.push({ name, data });
  }
  return createZip(entries);
}

function isZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** Lit une archive `.tricot`. */
export async function readTricot(bytes: Uint8Array): Promise<ReadResult> {
  const files = await readZip(bytes);
  const decoder = new TextDecoder();
  const patternRaw = files.get('pattern.json');
  if (!patternRaw) throw new Error('Archive .tricot invalide : « pattern.json » manquant.');

  const pattern = JSON.parse(decoder.decode(patternRaw)) as Pattern;
  const metaRaw = files.get('meta.json');
  const meta = metaRaw ? (JSON.parse(decoder.decode(metaRaw)) as PatternMeta) : {};

  const images: Record<string, Uint8Array> = {};
  const extras: Record<string, Uint8Array> = {};
  for (const [name, data] of files) {
    if (name === 'pattern.json' || name === 'meta.json' || name === 'LISEZMOI.txt') continue;
    if (name.startsWith('images/')) images[name] = data;
    else extras[name] = data;
  }

  return { pattern, meta, images, extras };
}

/** Accepte aussi un `pattern.json` nu (modèles d'exemple, échanges rapides). */
export async function readTricotOrJson(bytes: Uint8Array): Promise<ReadResult> {
  if (isZip(bytes)) return readTricot(bytes);
  const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  return fromJson(parsed);
}

export function fromJson(parsed: unknown): ReadResult {
  const obj = parsed as { pattern?: Pattern; meta?: PatternMeta; format?: string };
  if (obj && obj.pattern) {
    return { pattern: obj.pattern, meta: obj.meta ?? {} };
  }
  if (obj && obj.format === 'tricot') {
    return { pattern: obj as unknown as Pattern, meta: {} };
  }
  throw new Error('Fichier non reconnu : ni archive .tricot, ni pattern.json.');
}

/** Modèle vide, prêt à être édité. */
export function emptyPattern(title = 'Nouveau modèle'): Pattern {
  return {
    format: 'tricot',
    schemaVersion: SCHEMA_VERSION,
    id: randomId(),
    title,
    sizes: [{ id: 'unique', label: 'Taille unique' }],
    gauge: { stitches: 22, rows: 30, over: 10 },
    parts: [
      {
        id: 'partie-1',
        name: 'Première partie',
        construction: 'flat',
        rows: [
          {
            id: 'montage',
            label: 'Montage',
            sections: [{ runs: [{ stitch: 'co', count: 20 }] }],
          },
          {
            id: 'jersey',
            label: 'Jersey',
            repeat: 10,
            rows: [
              { id: 'jersey-end', side: 'rs', sections: [{ runs: [{ stitch: 'k', count: 20 }] }] },
              { id: 'jersey-env', side: 'ws', sections: [{ runs: [{ stitch: 'p', count: 20 }] }] },
            ],
          },
        ],
      },
    ],
  };
}
