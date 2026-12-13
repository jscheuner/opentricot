/**
 * Génération du diagramme (grille de symboles) depuis le modèle déroulé.
 *
 * Conventions respectées :
 *  - le rang 1 est en bas ;
 *  - rangs endroit et tours lus de droite à gauche, rangs envers de gauche à droite ;
 *  - numéros à droite pour les rangs endroit, à gauche pour les rangs envers.
 */

import type { ExpandedPart, ExpandedRow } from './expand.js';
import { stitchWidth } from './stitches.js';
import type { StitchDef } from './types.js';

export interface ChartCell {
  /** Colonne (0 = bord gauche), en cases. */
  x: number;
  /** Largeur en cases. */
  w: number;
  symbol: string;
  def: StitchDef;
  color?: string;
  title: string;
  sectionIndex: number;
  /** Index de la maille dans le rang (mode suivi). */
  stitchIndex: number;
}

export interface ChartRow {
  row: ExpandedRow;
  /** Ligne (0 = premier rang, dessiné en bas). */
  y: number;
  cells: ChartCell[];
  /** Colonnes de séparation entre sections. */
  dividers: number[];
}

export interface Chart {
  partId: string;
  partName: string;
  construction: 'flat' | 'round';
  /** Largeur en cases. */
  width: number;
  /** Hauteur en rangs. */
  height: number;
  rows: ChartRow[];
  legend: StitchDef[];
}

export interface ChartOptions {
  /** Premier rang affiché (1-based, inclus). */
  fromRow?: number;
  /** Dernier rang affiché (1-based, inclus). */
  toRow?: number;
}

export function buildChart(part: ExpandedPart, options: ChartOptions = {}): Chart {
  const from = Math.max(1, options.fromRow ?? 1);
  const to = Math.min(part.rows.length, options.toRow ?? part.rows.length);
  const rows = part.rows.slice(from - 1, to);
  const width = rows.reduce(
    (max, row) => Math.max(max, row.sections.reduce((n, s) => n + s.cells, 0)),
    0,
  );

  const legend = new Map<string, StitchDef>();
  const chartRows: ChartRow[] = rows.map((row, index) => {
    const cells: ChartCell[] = [];
    const dividers: number[] = [];
    const rtl = row.side === 'rs';
    let offset = 0;
    for (const section of row.sections) {
      if (offset > 0) dividers.push(rtl ? width - offset : offset);
      for (const run of section.runs) {
        // Aspect vu de l'endroit : sur un rang envers, une maille endroit se dessine en envers.
        const look = run.look;
        const w = stitchWidth(look);
        legend.set(look.id, look);
        for (let k = 0; k < run.count; k++) {
          const x = rtl ? width - offset - w : offset;
          cells.push({
            x,
            w,
            symbol: look.symbol,
            def: look,
            ...(run.yarn === undefined ? {} : { color: run.yarn }),
            title: `${section.name ? section.name + ' · ' : ''}${run.def.label}`,
            sectionIndex: run.sectionIndex,
            stitchIndex: run.firstIndex + k,
          });
          offset += w;
        }
      }
    }
    return { row, y: index, cells, dividers };
  });

  return {
    partId: part.id,
    partName: part.name,
    construction: part.construction,
    width,
    height: chartRows.length,
    rows: chartRows,
    legend: [...legend.values()],
  };
}

export interface SvgOptions {
  /** Taille d'une case en px (22 par défaut). */
  cell?: number;
  /** Rang à mettre en évidence (numéro du rang). */
  highlightRow?: number;
  /** Maille à entourer, dans le rang mis en évidence. */
  highlightStitch?: number;
  /** Couleurs des fils, par identifiant. */
  yarnColors?: Record<string, string>;
  /** Afficher les numéros de rangs. */
  rowNumbers?: boolean;
}

function esc(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** Diagramme en SVG autonome (affichage écran, impression et PDF). */
export function chartToSvg(chart: Chart, options: SvgOptions = {}): string {
  const cell = options.cell ?? 22;
  const rowNumbers = options.rowNumbers ?? true;
  const gutter = rowNumbers ? cell * 1.6 : 0;
  const w = chart.width * cell + gutter * 2;
  const h = chart.height * cell;
  const yarnColors = options.yarnColors ?? {};
  const parts: string[] = [];

  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" class="tricot-chart" role="img" aria-label="Diagramme ${esc(chart.partName)}">`,
    `<style>
      .tricot-chart text { font-family: ui-sans-serif, system-ui, sans-serif; }
      .tricot-chart .cell { stroke: var(--chart-grid, #94a3b8); stroke-width: 1; }
      .tricot-chart .sym { font-size: ${cell * 0.62}px; text-anchor: middle; dominant-baseline: central; fill: var(--chart-ink, #0f172a); }
      .tricot-chart .num { font-size: ${cell * 0.5}px; dominant-baseline: central; fill: var(--chart-muted, #64748b); }
      .tricot-chart .divider { stroke: var(--chart-ink, #0f172a); stroke-width: 1.6; }
      .tricot-chart .current-row { fill: var(--chart-current, #fde68a); }
      .tricot-chart .current-stitch { fill: none; stroke: var(--chart-cursor, #b45309); stroke-width: 2.5; }
    </style>`,
  );

  for (const chartRow of chart.rows) {
    const y = (chart.height - 1 - chartRow.y) * cell;
    const isCurrent = options.highlightRow === chartRow.row.number;
    if (isCurrent) {
      parts.push(`<rect class="current-row" x="${gutter}" y="${y}" width="${chart.width * cell}" height="${cell}"/>`);
    }
    for (const c of chartRow.cells) {
      const fill = c.def.noStitch
        ? 'var(--chart-nostitch, #e2e8f0)'
        : c.color
          ? yarnColors[c.color] ?? 'var(--chart-cell, transparent)'
          : isCurrent
            ? 'none'
            : 'var(--chart-cell, transparent)';
      parts.push(
        `<rect class="cell" x="${gutter + c.x * cell}" y="${y}" width="${c.w * cell}" height="${cell}" fill="${fill}"><title>${esc(c.title)}</title></rect>`,
      );
      if (c.symbol) {
        parts.push(
          `<text class="sym" x="${gutter + (c.x + c.w / 2) * cell}" y="${y + cell / 2}">${esc(c.symbol)}</text>`,
        );
      }
      if (isCurrent && options.highlightStitch === c.stitchIndex) {
        parts.push(
          `<rect class="current-stitch" x="${gutter + c.x * cell + 1}" y="${y + 1}" width="${c.w * cell - 2}" height="${cell - 2}"/>`,
        );
      }
    }
    for (const x of chartRow.dividers) {
      parts.push(`<line class="divider" x1="${gutter + x * cell}" y1="${y}" x2="${gutter + x * cell}" y2="${y + cell}"/>`);
    }
    if (rowNumbers) {
      const right = chartRow.row.side === 'rs';
      parts.push(
        right
          ? `<text class="num" x="${gutter + chart.width * cell + 4}" y="${y + cell / 2}">${chartRow.row.number}</text>`
          : `<text class="num" x="${gutter - 4}" y="${y + cell / 2}" text-anchor="end">${chartRow.row.number}</text>`,
      );
    }
  }

  parts.push('</svg>');
  return parts.join('\n');
}
