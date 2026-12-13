/**
 * Export PDF : une vue d'impression construite depuis le moteur, puis
 * « Enregistrer au format PDF » du navigateur.
 *
 * Aucun serveur, aucune bibliothèque PDF, et les diagrammes restent vectoriels.
 */

import { buildCompactChart, compactChartToSvg, expandMotif, gaugeText, motifText, patternText, usedStitches } from '../engine/index.js';
import { legendCell } from './cells.js';

const ROWS_PER_PAGE = 40;
import { h, svg } from './dom.js';
import { state } from './state.js';

function metaTable(): HTMLElement | null {
  const { stored, expanded } = state;
  if (!stored || !expanded) return null;
  const meta = stored.meta;
  const gauge = expanded.pattern.gauge;
  const sizeLabel = expanded.pattern.sizes.find((s) => s.id === expanded.size)?.label ?? expanded.size;
  const rows: [string, string | undefined][] = [
    ['Taille', sizeLabel],
    ['Auteur', meta.author],
    ['Licence', meta.license],
    ['Fil', meta.yarn],
    ['Aiguilles', meta.needles],
    ['Petit matériel', meta.notions],
    [
      'Échantillon',
      gauge ? gaugeText(gauge) : undefined,
    ],
  ];
  const measurements = Object.entries(meta.measurements ?? {})
    .map(([name, bySize]) => `${name} : ${bySize[expanded.size] ?? '—'} cm`)
    .join(' · ');
  if (measurements) rows.push(['Mesures finies', measurements]);

  return h(
    'table',
    { class: 'print-meta' },
    h(
      'tbody',
      {},
      rows
        .filter(([, value]) => !!value)
        .map(([label, value]) => h('tr', {}, h('th', { text: label }), h('td', { text: value! }))),
    ),
  );
}

/** Construit le document imprimable et ouvre la boîte d'impression. */
export function openPrintView(): void {
  const { expanded, stored } = state;
  if (!expanded || !stored) return;

  document.querySelector('#print-root')?.remove();
  const root = h('div', { attrs: { id: 'print-root' } });

  root.appendChild(
    h(
      'header',
      { class: 'print-cover' },
      h('h1', { text: expanded.pattern.title }),
      stored.meta.description ? h('p', { text: stored.meta.description }) : null,
      metaTable(),
    ),
  );

  for (const section of patternText(expanded)) {
    root.appendChild(
      h(
        'section',
        { class: 'print-part' },
        h('h2', { text: section.heading }),
        section.part.note ? h('p', { class: 'part-note', text: section.part.note }) : null,
        h('ol', { class: 'print-rows' }, section.lines.map((line) => h('li', { text: line }))),
      ),
    );
  }

  for (const motif of expanded.pattern.motifs ?? []) {
    const part = expandMotif(expanded.pattern, motif.id, expanded.size);
    if (!part) continue;
    root.appendChild(
      h(
        'section',
        { class: 'print-part' },
        h('h2', { text: `Motif ${motif.name}` }),
        svg(compactChartToSvg(buildCompactChart(part, { group: false }), { cell: 14, show: 'symbols' })),
        h('ol', { class: 'print-rows' }, motifText(part).map((line) => h('li', { text: line }))),
      ),
    );
  }

  const yarnColors = Object.fromEntries(
    (expanded.pattern.yarns ?? []).filter((y) => y.color).map((y) => [y.id, y.color!]),
  );
  const position = state.project?.position;
  for (const part of expanded.parts) {
    if (part.rows.length === 0) continue;
    const chart = buildCompactChart(part);
    if (chart.width === 0) continue;
    const highlight = position && position.partId === part.id ? { row: position.row, stitch: position.stitch } : undefined;
    // Une page tient environ 40 lignes de diagramme : au-delà, on coupe.
    const pages = Math.ceil(chart.rows.length / ROWS_PER_PAGE);
    for (let page = 0; page < pages; page++) {
      const rows = chart.rows.slice(page * ROWS_PER_PAGE, (page + 1) * ROWS_PER_PAGE);
      const range = pages > 1 ? ` (${rows[0]!.from} à ${rows[rows.length - 1]!.to})` : '';
      root.appendChild(
        h(
          'section',
          { class: 'print-chart' },
          h('h2', { text: `Diagramme — ${part.name}${range}` }),
          svg(compactChartToSvg({ ...chart, rows }, { cell: 14, yarnColors, ...(highlight ? { highlight } : {}) })),
        ),
      );
    }
  }

  root.appendChild(
    h(
      'section',
      { class: 'print-part' },
      h('h2', { text: 'Abréviations et symboles' }),
      h(
        'table',
        { class: 'legend' },
        h('tbody', {}, usedStitches(expanded).map((def) =>
          h(
            'tr',
            {},
            h('td', { class: 'legend-sym' }, legendCell(def)),
            h('td', { text: def.abbr || '—' }),
            h('td', { text: def.label }),
            h('td', { text: def.description ?? '' }),
          ),
        )),
      ),
    ),
  );

  root.appendChild(
    h('footer', { class: 'print-foot' },
      h('p', { text: `${expanded.pattern.title} — ${stored.meta.license ?? 'licence non précisée'} — explications et diagrammes générés par OpenTricot (logiciel libre).` })),
  );

  document.body.appendChild(root);
  document.body.classList.add('printing');
  const cleanup = (): void => {
    document.body.classList.remove('printing');
    root.remove();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => window.print(), 50);
}
