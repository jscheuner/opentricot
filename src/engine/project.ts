/**
 * La progression est séparée du modèle.
 *
 * Un fichier `.tricot` n'est jamais modifié par le mode suivi : on enregistre
 * à part un « projet » (modèle + taille + position + compteurs + notes), ce qui
 * permet de tricoter deux fois le même modèle et de garder intact un modèle
 * partagé ou acheté.
 */

import type { ExpandedPattern, ExpandedRow, ExpandedRun, ExpandedSection } from './expand.js';
import { stitchAt } from './expand.js';
import type { SizeId } from './types.js';
import { randomId } from './id.js';

export const PROJECT_SCHEMA_VERSION = '0.1.0';

export interface Position {
  partId: string;
  /** Numéro du rang dans la partie (1-based). */
  row: number;
  /** Index de la maille à tricoter (0-based). */
  stitch: number;
}

export interface Counter {
  id: string;
  label: string;
  value: number;
  /** Rappel tous les n rangs (« diminuer tous les 6 rangs »). */
  every?: number;
  /** Rang de référence du rappel. */
  fromRow?: number;
}

export interface ProjectNote {
  id: string;
  partId: string;
  row: number;
  text: string;
  /** Photo attachée (data URL ou nom de fichier). */
  photo?: string;
  created: string;
}

export interface Project {
  format: 'tricot-project';
  schemaVersion: string;
  id: string;
  /** Identifiant du modèle suivi. */
  patternId: string;
  /** Titre recopié pour l'affichage hors ligne. */
  patternTitle: string;
  size: SizeId;
  name?: string;
  created: string;
  modified: string;
  position: Position;
  counters: Counter[];
  notes: ProjectNote[];
  finished?: boolean;
}

export function newProject(expanded: ExpandedPattern, name?: string): Project {
  const now = new Date().toISOString();
  const first = expanded.parts.find((p) => p.rows.length > 0);
  return {
    format: 'tricot-project',
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: randomId(),
    patternId: expanded.pattern.id,
    patternTitle: expanded.pattern.title,
    size: expanded.size,
    ...(name === undefined ? {} : { name }),
    created: now,
    modified: now,
    position: { partId: first?.id ?? '', row: 1, stitch: 0 },
    counters: [],
    notes: [],
  };
}

/** Tous les rangs du modèle, dans l'ordre de tricotage. */
export function allRows(expanded: ExpandedPattern): ExpandedRow[] {
  return expanded.parts.flatMap((p) => p.rows);
}

function rowIndex(rows: ExpandedRow[], position: Position): number {
  return rows.findIndex((r) => r.partId === position.partId && r.number === position.row);
}

export interface PositionInfo {
  row: ExpandedRow;
  /** Index du rang dans l'ouvrage entier. */
  rowIndex: number;
  rowCount: number;
  section?: ExpandedSection;
  run?: ExpandedRun;
  /** Position de la maille dans sa série (0-based). */
  indexInRun: number;
  /** Instruction de la maille en cours. */
  instruction: string;
  /** Instruction de la maille suivante. */
  next?: string;
  finished: boolean;
  /** Avancement global, de 0 à 1. */
  progress: number;
}

/** Texte affiché en gros caractères en mode suivi. */
export function stitchInstruction(section: ExpandedSection | undefined, run: ExpandedRun | undefined): string {
  if (!run) return 'Ouvrage terminé';
  const base = run.def.description ?? run.def.label;
  const where = run.motif ? `${run.motif.name}, rang ${run.motif.row}` : undefined;
  const parts = [where, run.note, base].filter(Boolean) as string[];
  const text = parts.join(' — ');
  return section?.name ? `${section.name} : ${text}` : text;
}

export function positionInfo(expanded: ExpandedPattern, position: Position): PositionInfo | undefined {
  const rows = allRows(expanded);
  const index = rowIndex(rows, position);
  if (index < 0) return undefined;
  const row = rows[index]!;
  const worked = rows.slice(0, index).reduce((n, r) => n + r.stitchCount, 0) + Math.min(position.stitch, row.stitchCount);
  const total = rows.reduce((n, r) => n + r.stitchCount, 0);
  const here = stitchAt(row, position.stitch);
  const after = nextPosition(expanded, position);
  const nextInfo = after ? stitchAt(rows[rowIndex(rows, after)]!, after.stitch) : undefined;
  const finished = here === undefined;

  return {
    row,
    rowIndex: index,
    rowCount: rows.length,
    ...(here?.section === undefined ? {} : { section: here.section }),
    ...(here?.run === undefined ? {} : { run: here.run }),
    indexInRun: here?.indexInRun ?? 0,
    instruction: stitchInstruction(here?.section, here?.run),
    ...(nextInfo === undefined ? {} : { next: stitchInstruction(nextInfo.section, nextInfo.run) }),
    finished,
    progress: total > 0 ? worked / total : 0,
  };
}

function clampToRow(rows: ExpandedRow[], index: number, stitch: number): Position {
  const row = rows[index]!;
  return { partId: row.partId, row: row.number, stitch: Math.max(0, Math.min(stitch, row.stitchCount - 1)) };
}

/** Position de la maille suivante, ou `undefined` si l'ouvrage est fini. */
export function nextPosition(expanded: ExpandedPattern, position: Position): Position | undefined {
  const rows = allRows(expanded);
  const index = rowIndex(rows, position);
  if (index < 0) return undefined;
  const row = rows[index]!;
  if (position.stitch + 1 < row.stitchCount) {
    return { ...position, stitch: position.stitch + 1 };
  }
  const next = rows[index + 1];
  if (!next) return undefined;
  return { partId: next.partId, row: next.number, stitch: 0 };
}

/** Avance (ou recule) de `delta` mailles, en franchissant rangs et parties. */
export function moveStitch(expanded: ExpandedPattern, position: Position, delta: number): Position {
  const rows = allRows(expanded);
  let index = rowIndex(rows, position);
  if (index < 0) return position;
  let stitch = position.stitch + delta;

  while (stitch >= rows[index]!.stitchCount) {
    if (index + 1 >= rows.length) return clampToRow(rows, index, rows[index]!.stitchCount - 1);
    stitch -= rows[index]!.stitchCount;
    index++;
  }
  while (stitch < 0) {
    if (index === 0) return clampToRow(rows, 0, 0);
    index--;
    stitch += rows[index]!.stitchCount;
  }
  return clampToRow(rows, index, stitch);
}

/** Change de rang en gardant la première maille. */
export function moveRow(expanded: ExpandedPattern, position: Position, delta: number): Position {
  const rows = allRows(expanded);
  const index = rowIndex(rows, position);
  if (index < 0) return position;
  const target = Math.max(0, Math.min(rows.length - 1, index + delta));
  return clampToRow(rows, target, 0);
}

/**
 * Navigation par groupe : un groupe est une suite de mailles de même type
 * dans la même section. `-1` revient au début du groupe en cours (ou au
 * groupe précédent si on y est déjà), `+1` passe au groupe suivant.
 */
export function moveGroup(expanded: ExpandedPattern, position: Position, delta: number): Position {
  const rows = allRows(expanded);
  const index = rowIndex(rows, position);
  if (index < 0) return position;
  const here = stitchAt(rows[index]!, position.stitch);
  if (!here) return position;

  if (delta > 0) {
    return moveStitch(expanded, position, here.run.count - here.indexInRun);
  }
  if (here.indexInRun > 0) {
    return { ...position, stitch: here.run.firstIndex };
  }
  return startOfPreviousGroup(expanded, position);
}

function startOfPreviousGroup(expanded: ExpandedPattern, position: Position): Position {
  const before = moveStitch(expanded, position, -1);
  const rows = allRows(expanded);
  const index = rowIndex(rows, before);
  const here = index >= 0 ? stitchAt(rows[index]!, before.stitch) : undefined;
  if (!here) return before;
  return { ...before, stitch: here.run.firstIndex };
}

export type Step = 'stitch' | 'group' | 'row';

/** Le sélecteur de pas du mode suivi : Maille | Groupe | Tour. */
export function move(expanded: ExpandedPattern, position: Position, step: Step, delta: number): Position {
  switch (step) {
    case 'stitch':
      return moveStitch(expanded, position, delta);
    case 'group':
      return moveGroup(expanded, position, delta);
    case 'row':
      return moveRow(expanded, position, delta);
  }
}

/** Compteurs dont le rappel tombe sur ce rang. */
export function dueCounters(project: Project, row: ExpandedRow): Counter[] {
  return project.counters.filter((c) => {
    if (!c.every || c.every <= 0) return false;
    return (row.number - (c.fromRow ?? 1)) % c.every === 0;
  });
}

/** Fenêtre de rangs autour de la position : contrôle visuel du mode suivi. */
export function rowWindow(expanded: ExpandedPattern, position: Position, before = 2, after = 2): ExpandedRow[] {
  const rows = allRows(expanded);
  const index = rowIndex(rows, position);
  if (index < 0) return [];
  return rows.slice(Math.max(0, index - before), index + after + 1);
}
