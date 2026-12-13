/**
 * Génération des explications rang par rang depuis le modèle déroulé.
 * Rien n'est saisi deux fois : le texte est toujours produit par le moteur.
 */

import type { ExpandedPart, ExpandedPattern, ExpandedRow, ExpandedRun, ExpandedSection } from './expand.js';
import { stitchAt } from './expand.js';
import type { Gauge, StitchDef } from './types.js';

/**
 * « 30 m end. », « 2 jetés », « 3 × 2 m ens. end. ».
 *
 * Les abréviations qui commencent déjà par un chiffre (« 2 m ens. end. ») et
 * les torsades prennent un multiplicateur explicite, sinon l'explication
 * deviendrait ambiguë.
 */
export function runText(run: ExpandedRun): string {
  const def = run.def;
  if (def.noStitch) return '';
  const abbr = def.abbr || def.label;
  const needsTimes = /^\d/.test(abbr) || def.category === 'cable' || def.category === 'decrease';
  if (run.count === 1) return needsTimes ? abbr : `1 ${abbr}`;
  if (needsTimes) return `${run.count} × ${abbr}`;
  return `${run.count} ${def.abbrPlural ?? abbr}`;
}

function runsSignature(runs: ExpandedRun[]): string {
  return runs
    .map((r) => `${r.stitchId}:${r.count}:${r.note ?? ''}:${r.yarn ?? ''}:${r.motif ? `${r.motif.id}.${r.motif.row}` : ''}`)
    .join('|');
}

/**
 * Les séries d'une section, en texte. Un motif est cité par son nom et son
 * rang (« A.1, rang 3 ») plutôt que maille par maille : c'est ainsi que les
 * modèles publiés l'écrivent, et le détail est donné une fois avec le motif.
 * Chaque morceau garde les séries qu'il décrit (pour surligner la maille en cours).
 */
function runsItems(runs: ExpandedRun[]): { text: string; runs: ExpandedRun[] }[] {
  const out: { text: string; motif?: string; times: number; runs: ExpandedRun[] }[] = [];
  let occurrence = -1;
  for (const run of runs) {
    if (run.motif) {
      if (run.motif.occurrence === occurrence) {
        out[out.length - 1]!.runs.push(run);
        continue;
      }
      occurrence = run.motif.occurrence;
      const text = `${run.motif.name}, rang ${run.motif.row}`;
      const last = out[out.length - 1];
      if (last && last.motif === text) {
        last.times++;
        last.runs.push(run);
      } else out.push({ text, motif: text, times: 1, runs: [run] });
      continue;
    }
    occurrence = -1;
    out.push({ text: runText(run), times: 1, runs: [run] });
  }
  return out
    .map((o) => ({ text: o.times > 1 ? `${o.times} × ${o.text}` : o.text, runs: o.runs }))
    .filter((o) => o.text);
}

function runsText(runs: ExpandedRun[]): string[] {
  return runsItems(runs).map((o) => o.text);
}

export function sectionText(section: ExpandedSection, withName = true): string {
  const body = runsText(section.runs).join(', ');
  if (withName && section.name) return `${section.name} : ${body}`;
  return body;
}

/** Les rangs d'un motif, en texte : « Rang 1 : 2 m end., 1 jeté… ». */
export function motifText(motif: ExpandedPart): string[] {
  return motif.rows.map((row) => {
    const body = row.sections.flatMap((s) => s.runs).map(runText).filter(Boolean).join(', ');
    return `${row.label} : ${body} (${row.consumes} → ${row.produces} m)${row.note ? ` · ${row.note}` : ''}`;
  });
}

/** Regroupe les sections identiques qui se suivent (« Motif ×6 »). */
function groupSections(sections: ExpandedSection[]): { section: ExpandedSection; times: number; members: ExpandedSection[] }[] {
  const out: { section: ExpandedSection; times: number; members: ExpandedSection[] }[] = [];
  for (const section of sections) {
    const last = out[out.length - 1];
    if (
      last &&
      last.section.name === section.name &&
      runsSignature(last.section.runs) === runsSignature(section.runs)
    ) {
      last.times++;
      last.members.push(section);
    } else {
      out.push({ section, times: 1, members: [section] });
    }
  }
  return out;
}

/** Corps de l'instruction d'un rang, sans son étiquette. */
export function rowBody(row: ExpandedRow): string {
  return rowSegments(row).map((segment) => segment.text).join('');
}

/** Un morceau du texte d'un rang, situé par rapport à la maille en cours. */
export interface TextSegment {
  text: string;
  /** `done` : déjà tricoté ; `current` : contient la maille en cours. */
  state?: 'done' | 'current';
  /** Dans une répétition « [ … ] ×n » : laquelle est en cours (1 à n). */
  repeat?: { index: number; times: number };
}

/**
 * Le texte d'un rang découpé en morceaux (séries, motifs, séparateurs), pour
 * mettre en évidence celui de la maille `stitch` (0 = première maille du rang).
 * Mis bout à bout, les morceaux redonnent exactement `rowBody(row)`.
 */
export function rowSegments(row: ExpandedRow, stitch?: number): TextSegment[] {
  // Avec une seule section, son nom ferait doublon avec l'étiquette du rang.
  const named = row.sections.length > 1 && row.sections.some((s) => s.name);
  const here = stitch === undefined ? undefined : stitchAt(row, stitch);
  const out: TextSegment[] = [];

  for (const group of groupSections(row.sections)) {
    const items = runsItems(group.section.runs);
    const prefix = named && group.section.name ? `${group.section.name} : ` : '';
    if (!items.length && !prefix) continue;

    const last = group.members[group.members.length - 1]!;
    const ended = stitch !== undefined && last.firstIndex + last.stitchCount <= stitch;
    const memberIndex = here ? group.members.indexOf(here.section) : -1;
    // La série en cours, retrouvée dans le texte de la première occurrence du groupe.
    const runIndex = memberIndex >= 0 ? here!.section.runs.indexOf(here!.run) : -1;
    const currentItem = runIndex >= 0 ? items.findIndex((item) => item.runs.includes(group.section.runs[runIndex]!)) : -1;
    const repeat = group.times > 1 && memberIndex >= 0 ? { index: memberIndex + 1, times: group.times } : undefined;
    const groupState = ended ? ('done' as const) : undefined;

    if (out.length) out.push({ text: ' ; ', ...(groupState ? { state: groupState } : {}) });
    const plain = (text: string): TextSegment => ({ text, ...(groupState ? { state: groupState } : {}) });
    if (group.times > 1) out.push(plain('['));
    if (prefix) out.push(plain(prefix));
    items.forEach((item, index) => {
      if (index > 0) out.push(plain(', '));
      let state: TextSegment['state'] = groupState;
      if (index === currentItem) state = 'current';
      // Avant la maille en cours, dans la même section non répétée : déjà fait.
      else if (currentItem >= 0 && index < currentItem && group.times === 1) state = 'done';
      out.push({ text: item.text, ...(state ? { state } : {}), ...(index === currentItem && repeat ? { repeat } : {}) });
    });
    if (group.times > 1) out.push(plain(`] ×${group.times}`));
  }
  return out;
}

export interface TextOptions {
  /** Ajouter le nombre de mailles à la fin (« — 104 m »). */
  showCounts?: boolean;
  /** Ajouter la note du modèle. */
  showNotes?: boolean;
}

/** « Tour 12 : … — 104 m ». */
export function rowText(row: ExpandedRow, options: TextOptions = {}): string {
  const { showCounts = true, showNotes = true } = options;
  let text = `${row.label} : ${rowBody(row)}`;
  if (row.shortRow) text += ' (rang raccourci)';
  if (showCounts) text += ` — ${row.liveAfter} m`;
  if (showNotes && row.note) text += ` · ${row.note}`;
  return text;
}

export interface RowRange {
  /** Premier rang du groupe. */
  from: number;
  /** Dernier rang du groupe. */
  to: number;
  /** Nombre de rangs identiques. */
  times: number;
  row: ExpandedRow;
  /** Dernier rang du groupe. */
  last: ExpandedRow;
}

function rowSignature(row: ExpandedRow): string {
  return [
    row.side,
    row.note ?? '',
    row.shortRow ? 'short' : '',
    row.sections
      .map((s) => `${s.name ?? ''}{${runsSignature(s.runs)}}`)
      .join('/'),
  ].join('#');
}

/**
 * Regroupe les rangs identiques qui se suivent : « Tours 12 à 30 · ×19 ».
 * C'est la forme attendue aussi bien dans les explications qu'en mode suivi.
 */
export function groupRows(rows: ExpandedRow[]): RowRange[] {
  const out: RowRange[] = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (last && rowSignature(last.row) === rowSignature(row) && last.to === row.number - 1) {
      last.to = row.number;
      last.times++;
      last.last = row;
    } else {
      out.push({ from: row.number, to: row.number, times: 1, row, last: row });
    }
  }
  return out;
}

/** « Tour 12 », « Tours 12 à 30 (×19) ». */
export function rangeLabel(range: RowRange, construction: 'flat' | 'round'): string {
  if (range.times === 1) return range.row.label;
  return `${rangeName(range, construction)} (×${range.times})`;
}

/**
 * Nom d'un groupe de rangs, sans le « ×n » : « Tours 12 à 30 ». Si le modèle
 * numérote lui-même ses rangs (« Côtes, tour 2 » … « Côtes, tour 11 »), ce
 * sont ses numéros qui comptent, pas la position du rang dans la partie.
 */
export function rangeName(range: RowRange, construction: 'flat' | 'round'): string {
  if (range.times === 1) return range.row.label;
  const a = /^(.*\S)\s+(\d+)$/.exec(range.row.label);
  const b = /^(.*\S)\s+(\d+)$/.exec(range.last.label);
  if (a && b && a[1] === b[1] && Number(b[2]) - Number(a[2]) === range.times - 1) {
    return `${a[1]!.replace(/(\p{L}+)$/u, '$1s')} ${a[2]} à ${b[2]}`;
  }
  const word = construction === 'round' ? 'Tour' : 'Rang';
  return `${word}s ${range.from} à ${range.to}`;
}

export function partText(part: ExpandedPart, options: TextOptions = {}): string[] {
  const { showCounts = true, showNotes = true } = options;
  return groupRows(part.rows).map((range) => {
    let text = `${rangeLabel(range, part.construction)} : ${rowBody(range.row)}`;
    if (range.row.shortRow) text += ' (rang raccourci)';
    if (showCounts) text += ` — ${range.row.liveAfter} m`;
    if (showNotes && range.row.note) text += ` · ${range.row.note}`;
    return text;
  });
}

/** « Empiècement raglan — en rond, 37 tours, 104 → 248 m ». */
export function partHeading(part: ExpandedPart): string {
  const how = part.construction === 'round' ? 'en rond' : 'en allers-retours';
  const unit = part.construction === 'round' ? 'tour' : 'rang';
  const count = part.rows.length;
  const peak = part.rows.reduce((max, r) => Math.max(max, r.liveAfter), part.startStitches);
  const counts =
    part.endStitches === 0 && peak > 0
      ? `jusqu'à ${peak} m, rabattues`
      : `${part.startStitches} → ${part.endStitches} m`;
  return `${part.name} — ${how}, ${count} ${unit}${count > 1 ? 's' : ''}, ${counts}`;
}

export interface PatternTextSection {
  part: ExpandedPart;
  heading: string;
  lines: string[];
}

/** Explications complètes, partie par partie. */
export function patternText(expanded: ExpandedPattern, options: TextOptions = {}): PatternTextSection[] {
  return expanded.parts.map((part) => ({
    part,
    heading: partHeading(part),
    lines: partText(part, options),
  }));
}

/** Abréviations réellement utilisées, pour la légende et le PDF. */
export function usedStitches(expanded: ExpandedPattern): StitchDef[] {
  const used = new Map<string, StitchDef>();
  for (const part of expanded.parts) {
    for (const row of part.rows) {
      for (const section of row.sections) {
        for (const run of section.runs) {
          used.set(run.stitchId, run.def);
          // Les symboles des rangs envers (vus de l'endroit) doivent aussi être expliqués.
          if (!used.has(run.look.id)) used.set(run.look.id, run.look);
        }
      }
    }
  }
  return [...used.values()];
}

/** Explications en texte brut (export, aperçu, tests). */
export function patternToPlainText(expanded: ExpandedPattern, options: TextOptions = {}): string {
  const lines: string[] = [];
  const sizeLabel = expanded.pattern.sizes.find((s) => s.id === expanded.size)?.label ?? expanded.size;
  lines.push(expanded.pattern.title, `Taille : ${sizeLabel}`, '');
  for (const section of patternText(expanded, options)) {
    lines.push(section.heading.toUpperCase(), '');
    if (section.part.note) lines.push(section.part.note, '');
    lines.push(...section.lines, '');
  }
  lines.push('ABRÉVIATIONS', '');
  for (const def of usedStitches(expanded)) {
    if (def.abbr) lines.push(`${def.abbr} — ${def.label}`);
  }
  return lines.join('\n');
}

/** « 22 m × 30 rangs pour 10 cm en jersey », « 28 rangs pour 10 cm ». */
export function gaugeText(gauge: Gauge): string {
  const parts = [
    gauge.stitches !== undefined ? `${gauge.stitches} m` : '',
    gauge.rows !== undefined ? `${gauge.rows} rangs` : '',
  ].filter(Boolean);
  return `${parts.join(' × ')} pour ${gauge.over ?? 10} cm${gauge.pattern ? ` en ${gauge.pattern}` : ''}`;
}
