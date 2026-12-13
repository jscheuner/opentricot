/**
 * Diagramme compact : toute une partie lisible d'un coup d'œil.
 *
 * Repris du prototype « Suivi des mailles » :
 *  - une case par maille, numérotée dans l'ordre du tricot ;
 *  - les rangs identiques consécutifs sont regroupés (« Tours 12 à 30 · ×19 ») ;
 *  - les séries de plus de 10 mailles régulières (jersey, côtes…) sont
 *    dessinées avec 5 cases et un compteur ;
 *  - les sections (Devant, Raglan, Manche…) restent alignées d'un rang à l'autre ;
 *  - rangs endroit et tours lus de droite à gauche, rangs envers de gauche à droite.
 *
 * Ce module ne produit que des données : l'écran (HTML) et le PDF (SVG)
 * dessinent le même modèle.
 */

import type { ExpandedPart, ExpandedRow, ExpandedSection } from './expand.js';
import { stitchColors, stitchWidth } from './stitches.js';
import { groupRows, rangeName } from './text.js';
import type { StitchDef } from './types.js';

/** Au-delà de ce nombre de mailles régulières, une série est résumée. */
export const COMPACT_RUN_MIN = 11;
/** Nombre de cases dessinées pour une série résumée. */
export const COMPACT_SAMPLES = 5;
/** Période maximale d'un motif résumable (côtes 2/2 = 4). */
const MAX_PERIOD = 4;

export interface CompactStitch {
  kind: 'stitch';
  /** Index de la maille dans le rang (0-based, ordre du tricot). */
  index: number;
  /** Largeur en cases. */
  units: number;
  def: StitchDef;
  yarn?: string;
}

export interface CompactGroup {
  kind: 'group';
  /** Premier et dernier index de la série, dans l'ordre du tricot. */
  first: number;
  last: number;
  count: number;
  /** 5 cases représentatives, dans l'ordre de lecture (gauche → droite). */
  samples: StitchDef[];
  units: number;
}

export type CompactItem = CompactStitch | CompactGroup;

export interface CompactSlot {
  name?: string;
  /** Nombre de répétitions fusionnées (côtes ×22…). */
  repeats: number;
  stitchCount: number;
  /** Cases dans l'ordre de lecture, de gauche à droite. */
  items: CompactItem[];
  units: number;
}

export interface CompactColumn {
  name?: string;
  /** Décalage en cases depuis le bord gauche (sans les espaces entre colonnes). */
  offset: number;
  units: number;
}

export interface CompactRow {
  /** Premier rang tricoté du groupe : il sert de modèle aux suivants. */
  row: ExpandedRow;
  from: number;
  to: number;
  times: number;
  label: string;
  /** Sections de gauche à droite. */
  slots: CompactSlot[];
  /** Vrai si le rang n'a pas la structure des colonnes : il est centré sur toute la largeur. */
  spansAll: boolean;
}

export interface CompactChart {
  partId: string;
  partName: string;
  construction: 'flat' | 'round';
  /**
   * « physical » : tous les rangs ont la même largeur, les cases sont posées
   * bout à bout et chaque maille reste au-dessus de celle du rang précédent,
   * même si les sections ne commencent pas au même endroit (lisières, motifs
   * décalés). « columns » : la largeur change (augmentations), chaque section
   * est centrée dans sa colonne.
   */
  layout: 'physical' | 'columns';
  columns: CompactColumn[];
  /** Largeur totale en cases (sans les espaces entre colonnes). */
  width: number;
  /** Rangs dans l'ordre du tricot : le premier est dessiné en bas. */
  rows: CompactRow[];
  legend: StitchDef[];
}

interface Flat {
  index: number;
  def: StitchDef;
  yarn?: string;
}

/** Sections répétées consécutives (« Côtes » ×22) fusionnées en une seule. */
function logicalSections(row: ExpandedRow): { name?: string; repeats: number; parts: ExpandedSection[] }[] {
  const out: { name?: string; repeats: number; parts: ExpandedSection[] }[] = [];
  for (const section of row.sections) {
    const last = out[out.length - 1];
    if (
      last &&
      section.repeatCount > 1 &&
      section.repeatIndex > 1 &&
      last.name === section.name
    ) {
      last.parts.push(section);
      last.repeats++;
    } else {
      out.push({ ...(section.name === undefined ? {} : { name: section.name }), repeats: 1, parts: [section] });
    }
  }
  return out;
}

function flatten(parts: ExpandedSection[]): Flat[] {
  const out: Flat[] = [];
  for (const section of parts) {
    for (const run of section.runs) {
      for (let k = 0; k < run.count; k++) {
        // Le diagramme montre l'aspect vu de l'endroit (`look`), pas le geste.
        out.push({ index: run.firstIndex + k, def: run.look, ...(run.yarn === undefined ? {} : { yarn: run.yarn }) });
      }
    }
  }
  return out;
}

function sameLook(a: Flat, b: Flat): boolean {
  return a.def.id === b.def.id && a.yarn === b.yarn;
}

/** Longueur de la plus longue série périodique (période ≤ 4) qui commence en `a`. */
function periodicLength(list: Flat[], a: number): number {
  let best = 1;
  for (let period = 1; period <= MAX_PERIOD; period++) {
    let b = a + period;
    if (b > list.length) break;
    if (list.slice(a, b).some((f) => stitchWidth(f.def) !== 1)) break;
    while (b < list.length && sameLook(list[b]!, list[b - period]!) && stitchWidth(list[b]!.def) === 1) b++;
    const length = b - a;
    // Au moins deux motifs complets, sinon ce n'est pas une répétition.
    if (length >= 2 * period && length > best) best = length;
  }
  return best;
}

/** Cases d'une section, dans l'ordre du tricot. */
function sectionItems(list: Flat[]): CompactItem[] {
  const items: CompactItem[] = [];
  let a = 0;
  while (a < list.length) {
    const length = periodicLength(list, a);
    if (length >= COMPACT_RUN_MIN) {
      const run = list.slice(a, a + length);
      const pick = [0, 1, Math.floor(length / 2), length - 2, length - 1];
      items.push({
        kind: 'group',
        first: run[0]!.index,
        last: run[length - 1]!.index,
        count: length,
        samples: pick.map((i) => run[i]!.def),
        units: COMPACT_SAMPLES,
      });
      a += length;
    } else {
      const f = list[a]!;
      items.push({
        kind: 'stitch',
        index: f.index,
        units: stitchWidth(f.def),
        def: f.def,
        ...(f.yarn === undefined ? {} : { yarn: f.yarn }),
      });
      a++;
    }
  }
  return items;
}

/** Sections d'un rang, de gauche à droite, en cases de diagramme (mode suivi). */
export function compactRowSlots(row: ExpandedRow): CompactSlot[] {
  const rtl = row.side === 'rs';
  const slots = logicalSections(row).map((logical): CompactSlot => {
    let items = sectionItems(flatten(logical.parts));
    if (rtl) {
      items = items.reverse().map((item) =>
        item.kind === 'group' ? { ...item, samples: [...item.samples].reverse() } : item,
      );
    }
    return {
      ...(logical.name === undefined ? {} : { name: logical.name }),
      repeats: logical.repeats,
      stitchCount: logical.parts.reduce((n, s) => n + s.stitchCount, 0),
      items,
      units: items.reduce((n, item) => n + item.units, 0),
    };
  });
  // De gauche à droite : un rang endroit commence à droite.
  return rtl ? slots.reverse() : slots;
}

/** Construit le diagramme compact d'une partie. */
export function buildCompactChart(part: ExpandedPart, options: { group?: boolean } = {}): CompactChart {
  // Un motif (mini-diagramme) montre chaque rang, même identique au précédent.
  const ranges =
    options.group === false
      ? part.rows.map((row) => ({ from: row.number, to: row.number, times: 1, row, last: row }))
      : groupRows(part.rows);
  const rows: CompactRow[] = ranges.map((range) => ({
    row: range.row,
    from: range.from,
    to: range.to,
    times: range.times,
    label: rangeName(range, part.construction),
    slots: compactRowSlots(range.row),
    spansAll: false,
  }));

  // Les colonnes suivent la structure la plus détaillée de la partie.
  const structure = rows.reduce<CompactRow | undefined>((best, r) => (!best || r.slots.length > best.slots.length ? r : best), undefined);
  const count = structure?.slots.length ?? 0;
  const columns: CompactColumn[] = (structure?.slots ?? []).map((slot) => ({
    ...(slot.name === undefined ? {} : { name: slot.name }),
    offset: 0,
    units: 0,
  }));

  for (const r of rows) {
    const aligned = r.slots.length === count && count > 0;
    r.spansAll = !aligned || count === 1;
    if (aligned) r.slots.forEach((slot, i) => (columns[i]!.units = Math.max(columns[i]!.units, slot.units)));
  }
  const totals = rows.map((r) => r.slots.reduce((n, s) => n + s.units, 0));
  const layout: CompactChart['layout'] = count > 1 && totals.every((t) => t === totals[0]) ? 'physical' : 'columns';
  if (layout === 'physical') {
    // Colonnes d'en-tête : celles du premier rang qui a la structure complète.
    structure!.slots.forEach((slot, i) => (columns[i]!.units = slot.units));
    for (const r of rows) r.spansAll = false;
  }
  let offset = 0;
  for (const column of columns) {
    column.offset = offset;
    offset += column.units;
  }
  const spanning = rows.filter((r) => r.spansAll).map((r) => r.slots.reduce((n, s) => n + s.units, 0));
  const width = Math.max(offset, ...spanning, 0);

  const legend = new Map<string, StitchDef>();
  for (const r of rows) {
    for (const slot of r.slots) {
      for (const item of slot.items) {
        if (item.kind === 'stitch') legend.set(item.def.id, item.def);
        else for (const def of item.samples) legend.set(def.id, def);
      }
    }
  }

  return {
    partId: part.id,
    partName: part.name,
    construction: part.construction,
    layout,
    columns: count > 1 ? columns : [],
    width,
    rows,
    legend: [...legend.values()],
  };
}

/**
 * Décalage (en cases) d'une section dans sa colonne. Les colonnes du bord
 * se collent à leur voisine (le devant contre le raglan, comme sur un
 * diagramme papier), les autres sont centrées.
 */
export function columnPad(index: number, count: number, columnUnits: number, slotUnits: number): number {
  const free = Math.max(0, columnUnits - slotUnits);
  if (count > 1 && index === 0) return free;
  if (count > 1 && index === count - 1) return 0;
  return Math.floor(free / 2);
}

/** Le groupe de rangs du diagramme qui contient le rang `number`. */
export function compactRowOf(chart: CompactChart, number: number): CompactRow | undefined {
  return chart.rows.find((r) => r.from <= number && number <= r.to);
}

export interface CompactSvgOptions {
  /** Taille d'une case en px (14 par défaut). */
  cell?: number;
  /** « numbers » : numéro de la maille ; « symbols » : symbole standard. */
  show?: 'numbers' | 'symbols';
  /** Position à entourer (numéro de rang et index de maille). */
  highlight?: { row: number; stitch: number };
  yarnColors?: Record<string, string>;
}

function esc(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** Version vectorielle du diagramme compact : impression et PDF. */
export function compactChartToSvg(chart: CompactChart, options: CompactSvgOptions = {}): string {
  const s = options.cell ?? 14;
  const pitch = s + 1;
  const gap = chart.layout === 'physical' ? 0 : Math.round(s * 0.4);
  const labelW = s * 9;
  const groupLabel = s * 0.8;
  const rowH = s + groupLabel + 4;
  const header = chart.columns.length ? s * 1.4 : 0;
  const gridW = chart.width * pitch + Math.max(0, chart.columns.length - 1) * gap;
  const W = labelW + gridW;
  const H = header + chart.rows.length * rowH;
  const show = options.show ?? 'numbers';
  const out: string[] = [];

  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="tricot-compact" role="img" aria-label="Diagramme ${esc(chart.partName)}">`,
    `<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#D3D1C7"/><rect width="3" height="6" fill="#B4B2A9"/></pattern></defs>`,
    `<style>.tricot-compact text{font-family:Figtree,system-ui,sans-serif}.tricot-compact .n{font-size:${s * 0.5}px;text-anchor:middle;dominant-baseline:central}.tricot-compact .lab{font-size:${s * 0.62}px;font-weight:700;fill:#1d1f23}.tricot-compact .sub{font-size:${s * 0.52}px;fill:#5a5d64}.tricot-compact .gl{font-size:${s * 0.5}px;font-weight:700;text-anchor:middle;fill:#1d1f23}.tricot-compact .hd{font-size:${s * 0.58}px;text-anchor:middle;fill:#5a5d64}</style>`,
  );

  const colX = (i: number): number => labelW + chart.columns[i]!.offset * pitch + i * gap;
  chart.columns.forEach((col, i) => {
    if (!col.name || !col.units) return;
    const x = colX(i);
    const w = col.units * pitch - 1;
    out.push(
      `<text class="hd" x="${x + w / 2}" y="${header / 2}" dominant-baseline="central">${esc(col.name)}</text>`,
      `<line x1="${x}" x2="${x + w}" y1="${header - 2}" y2="${header - 2}" stroke="#cfccc6"/>`,
    );
  });

  const cellSvg = (x: number, y: number, units: number, def: StitchDef, text: string, yarn: string | undefined, current: boolean): string => {
    const c = stitchColors(def, yarn ? options.yarnColors?.[yarn] : undefined);
    const w = units * pitch - 1;
    const fill = def.noStitch ? 'none' : c.hatch ? 'url(#hatch)' : (c.fill ?? (c.tone === 'purl' ? '#d3d0c8' : '#ecebe7'));
    const stroke = c.fill || def.noStitch ? '' : ' stroke="#cfccc6" stroke-width=".5"';
    let svg = `<rect x="${x}" y="${y}" width="${w}" height="${s}" rx="1.5" fill="${fill}"${stroke}/>`;
    if (c.dot) {
      const r = s * 0.14;
      svg += `<circle cx="${x + w - r - 1}" cy="${y + r + 1}" r="${r}" fill="${c.dot === 'hollow' ? '#fff' : c.ink}" stroke="${c.ink}" stroke-width=".6"/>`;
    }
    if (text) svg += `<text class="n" x="${x + w / 2}" y="${y + s / 2}" fill="${c.ink ?? '#5a5d64'}">${esc(text)}</text>`;
    if (current) svg += `<rect x="${x - 1.5}" y="${y - 1.5}" width="${w + 3}" height="${s + 3}" fill="none" stroke="#e3a21a" stroke-width="2"/>`;
    return svg;
  };

  // Le premier rang tricoté est en bas.
  chart.rows.forEach((r, i) => {
    const y0 = header + (chart.rows.length - 1 - i) * rowH;
    const cy = y0 + groupLabel + 2;
    const hl = options.highlight && r.from <= options.highlight.row && options.highlight.row <= r.to ? options.highlight : undefined;
    out.push(
      `<text class="lab" x="0" y="${cy + s * 0.35}"${hl ? ' fill="#b77d06"' : ''}>${esc(r.label + (r.times > 1 ? ` ×${r.times}` : ''))}</text>`,
      `<text class="sub" x="0" y="${cy + s * 1.05}">${r.row.liveAfter} m ${r.row.side === 'rs' ? '←' : '→'}</text>`,
    );
    const total = r.slots.reduce((n, sl) => n + sl.units, 0);
    r.slots.forEach((slot, j) => {
      let x: number;
      if (chart.layout === 'physical') {
        x = labelW + r.slots.slice(0, j).reduce((n, sl) => n + sl.units, 0) * pitch;
      } else if (r.spansAll) {
        const before = r.slots.slice(0, j).reduce((n, sl) => n + sl.units, 0);
        x = labelW + ((gridW - (total * pitch - 1)) / 2) + before * pitch;
      } else {
        const col = chart.columns[j];
        x = col ? colX(j) + columnPad(j, chart.columns.length, col.units, slot.units) * pitch : labelW;
      }
      for (const item of slot.items) {
        if (item.kind === 'stitch') {
          const text = show === 'numbers' ? String(item.index + 1) : item.def.symbol;
          out.push(cellSvg(x, cy, item.units, item.def, text, item.yarn, hl?.stitch === item.index));
        } else {
          const inside = hl && hl.stitch >= item.first && hl.stitch <= item.last;
          const gw = COMPACT_SAMPLES * pitch - 1;
          out.push(
            `<text class="gl" x="${x + gw / 2}" y="${cy - 3}">${item.count} m</text>`,
            `<line x1="${x + 1}" x2="${x + gw - 1}" y1="${cy - 1.2}" y2="${cy - 1.2}" stroke="#5a5d64" stroke-width=".6"/>`,
          );
          const ends = [Math.min(item.first, item.last), Math.max(item.first, item.last)];
          const rtl = r.row.side === 'rs';
          item.samples.forEach((def, k) => {
            let text = '·';
            if (show === 'symbols') text = k === 2 ? '…' : def.symbol;
            else if (k === 0) text = String((rtl ? ends[1]! : ends[0]!) + 1);
            else if (k === 4) text = String((rtl ? ends[0]! : ends[1]!) + 1);
            out.push(cellSvg(x + k * pitch, cy, 1, def, text, undefined, !!inside && k === 2));
          });
        }
        x += item.units * pitch;
      }
    });
  });

  out.push('</svg>');
  return out.join('');
}
