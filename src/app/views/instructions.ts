/**
 * Explications rang par rang, générées depuis le modèle.
 * Chaque rang est cliquable : il devient la position du mode suivi.
 */

import {
  expandMotif,
  gaugeText,
  groupRows,
  motifText,
  patternText,
  rowBody,
  rowSegments,
  runText,
  stitchAt,
  usedStitches,
  type RowRange,
} from '../../engine/index.js';
import { h } from '../dom.js';
import { legendCell } from '../cells.js';
import { setPosition, state } from '../state.js';
import { openPrintView } from '../print.js';

export function render(container: HTMLElement): void {
  const { expanded, report, stored } = state;
  if (!expanded || !stored) {
    container.replaceChildren(h('div', { class: 'empty' }, h('p', { text: 'Ouvrez un modèle.' })));
    return;
  }

  const meta = stored.meta;
  const gauge = expanded.pattern.gauge;
  const nodes: HTMLElement[] = [
    h(
      'header',
      { class: 'doc-head' },
      h('h1', { text: expanded.pattern.title }),
      h('p', {
        class: 'muted',
        text: [meta.author && `par ${meta.author}`, meta.license, meta.yarn, meta.needles]
          .filter(Boolean)
          .join(' · '),
      }),
      gauge
        ? h('p', {
            class: 'muted',
            text: `Échantillon : ${gaugeText(gauge)}`,
          })
        : null,
      h(
        'div',
        { class: 'card-actions' },
        h('button', { class: 'btn', text: '🖨 Imprimer / PDF', on: { click: () => openPrintView() } }),
      ),
    ),
  ];

  if (report && !report.ok) {
    nodes.push(
      h(
        'div',
        { class: 'alert alert--error' },
        h('strong', { text: `${report.errors.length} erreur(s) de comptes de mailles` }),
        h(
          'ul',
          {},
          report.errors.slice(0, 10).map((issue) =>
            h('li', {
              text: `${issue.size ? `[${issue.size}] ` : ''}${issue.partId ?? ''}${issue.rowNumber ? ` · rang ${issue.rowNumber}` : ''} — ${issue.message}`,
            }),
          ),
        ),
      ),
    );
  } else if (report?.warnings.length) {
    nodes.push(
      h('div', { class: 'alert' }, h('strong', { text: `${report.warnings.length} avertissement(s)` }),
        h('ul', {}, report.warnings.slice(0, 6).map((issue) => h('li', { text: issue.message })))),
    );
  } else {
    nodes.push(h('p', { class: 'badge badge--ok', text: 'Comptes de mailles vérifiés sur toutes les tailles' }));
  }

  // Les motifs sont détaillés une fois ; les rangs y renvoient (« A.1, rang 3 »).
  for (const motif of expanded.pattern.motifs ?? []) {
    const part = expandMotif(expanded.pattern, motif.id, expanded.size);
    if (!part) continue;
    nodes.push(
      h(
        'section',
        { class: 'part part--motif' },
        h('h2', { text: `Motif ${motif.name}` }),
        h('p', { class: 'part-note', text: motif.note ?? 'Rangs lus sur l’endroit ; sur un rang envers, lire le rang dans l’autre sens.' }),
        h('ol', { class: 'rows' }, motifText(part).map((line) => h('li', { class: 'row-line row-line--static', text: line }))),
      ),
    );
  }

  // La progression du mode suivi : rangs faits estompés, rang en cours en évidence.
  const position = state.project?.position;
  const currentPart = position ? expanded.parts.findIndex((p) => p.id === position.partId) : -1;
  const allRows = expanded.parts.flatMap((p) => p.rows);
  const doneRows = position
    ? allRows.findIndex((r) => r.partId === position.partId && r.number === position.row)
    : -1;
  if (position && doneRows >= 0) {
    nodes.push(
      h('p', {
        class: 'progress-line',
        text: `${doneRows} ${doneRows > 1 ? 'rangs tricotés' : 'rang tricoté'} sur ${allRows.length} · suivi en cours : ${expanded.parts[currentPart]?.name ?? ''}, ${allRows[doneRows]!.label.toLowerCase()}`,
      }),
    );
  }

  patternText(expanded).forEach((section, partIndex) => {
    const part = section.part;
    const partState = currentPart < 0 ? 'todo' : partIndex < currentPart ? 'done' : partIndex === currentPart ? 'current' : 'todo';
    const list = h('ol', { class: 'rows' });
    const ranges = groupRows(part.rows);
    ranges.forEach((range, index) => {
      const line = section.lines[index] ?? rowBody(range.row);
      let rowState: 'done' | 'current' | 'todo' = partState === 'done' ? 'done' : 'todo';
      if (partState === 'current' && position) {
        if (range.to < position.row) rowState = 'done';
        else if (range.from <= position.row) rowState = 'current';
      }
      const word = part.construction === 'round' ? 'tour' : 'rang';
      const repeat = rowState === 'current' && position ? currentRepeat(range, position.row, position.stitch) : undefined;
      const inRun = rowState === 'current' && position ? stitchAt(rowOf(range, position.row), position.stitch) : undefined;
      const here =
        rowState === 'current' && position
          ? [
              range.times > 1 ? `${word} ${position.row - range.from + 1} / ${range.times}` : '',
              repeat ? `répétition ${repeat.index} / ${repeat.times}` : '',
              `maille ${position.stitch + 1} / ${range.row.stitchCount}`,
              // Où l'on en est dans la partie surlignée (« 11 / 14 »).
              inRun && inRun.run.count > 1 && !inRun.run.motif ? `« ${runText(inRun.run)} » ${inRun.indexInRun + 1} / ${inRun.run.count}` : '',
            ]
              .filter(Boolean)
              .join(' · ')
          : '';
      list.appendChild(
        h(
          'li',
          {
            class: `row-line row-line--${rowState}`,
            title: 'Reprendre le suivi à ce rang',
            ...(rowState === 'current' ? { attrs: { 'aria-current': 'step' } } : {}),
            on: {
              click: () => {
                setPosition({ partId: part.id, row: range.from, stitch: 0 });
                location.hash = '#/suivi';
              },
            },
          },
          rowState === 'done' ? h('span', { class: 'row-check', text: '✓', attrs: { 'aria-label': 'tricoté' } }) : null,
          rowState === 'current' && position ? highlighted(line, range, position.row, position.stitch) : h('span', { text: line }),
          here ? h('span', { class: 'row-here', text: `Vous êtes ici · ${here}` }) : null,
        ),
      );
    });
    nodes.push(
      h(
        'section',
        { class: `part part--${partState}` },
        h(
          'h2',
          {},
          section.heading,
          partState === 'done' ? h('span', { class: 'part-tag', text: 'terminé' }) : null,
          partState === 'current' ? h('span', { class: 'part-tag part-tag--cur', text: 'en cours' }) : null,
        ),
        part.note ? h('p', { class: 'part-note', text: part.note }) : null,
        list,
      ),
    );
  });

  nodes.push(
    h(
      'section',
      { class: 'part' },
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
            h('td', { class: 'muted', text: def.description ?? '' }),
          ),
        )),
      ),
    ),
  );

  container.replaceChildren(...nodes);
  // On arrive directement sur le rang en cours.
  const current = container.querySelector<HTMLElement>('.row-line--current');
  if (current) requestAnimationFrame(() => current.scrollIntoView({ block: 'center' }));
}

/** Le rang réellement en cours dans un groupe de rangs identiques. */
function rowOf(range: RowRange, rowNumber: number): RowRange['row'] {
  return rowNumber === range.last.number ? range.last : range.row;
}

function currentRepeat(range: RowRange, rowNumber: number, stitch: number): { index: number; times: number } | undefined {
  return rowSegments(rowOf(range, rowNumber), stitch).find((s) => s.repeat)?.repeat;
}

/**
 * Le texte du rang en cours, avec la partie de la maille en cours surlignée
 * (comme le marqueur safran du suivi) et ce qui est déjà tricoté estompé.
 */
function highlighted(line: string, range: RowRange, rowNumber: number, stitch: number): HTMLElement {
  const row = rowOf(range, rowNumber);
  const body = rowBody(range.row);
  const start = line.indexOf(' : ') + 3;
  // Par sécurité : si le texte ne se découpe pas comme prévu, on l'affiche tel quel.
  if (start < 3 || !line.startsWith(body, start) || rowBody(row) !== body) return h('span', { text: line });

  const segments = rowSegments(row, stitch).map((segment) =>
    segment.state === 'current'
      ? h('mark', { class: 'here-mark', text: segment.text })
      : segment.state === 'done'
        ? h('span', { class: 'seg-done', text: segment.text })
        : segment.text,
  );
  return h('span', {}, line.slice(0, start), ...segments, line.slice(start + body.length));
}
