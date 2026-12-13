/**
 * Diagramme : toutes les parties du modèle, en carrés colorés numérotés,
 * avec la position du mode suivi en safran.
 *
 * Repris du prototype « Suivi des mailles » : rangs identiques regroupés,
 * longues séries résumées en 5 carrés, survol / toucher pour lire la maille,
 * double-clic / double-toucher pour s'y placer.
 */

import {
  buildCompactChart,
  columnPad,
  expandMotif,
  compactRowOf,
  stitchAt,
  stitchInstruction,
  type CompactChart,
  type CompactRow,
  type StitchDef,
} from '../../engine/index.js';
import { cellNode, getShow, setShow, slotContent, type Show } from '../chart-cells.js';
import { h, toast } from '../dom.js';
import { setPosition, state } from '../state.js';

const PREF_CELL = 'opentricot:chartCell';

function pref(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function setPref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* stockage indisponible : réglage gardé pour cette session */
  }
}

let show: Show = getShow();
let cell = Number(pref(PREF_CELL, '22')) || 22;
/** Recentrer sur la position au prochain rendu (arrivée sur l'écran). */
let recenter = true;
let lastHash = '';
let scrollBound = false;

interface CellInfo {
  partId: string;
  row: number;
  stitch: number;
  head: string;
  text: string;
}

function rowNode(
  chart: CompactChart,
  r: CompactRow,
  position: { row: number; stitch: number } | undefined,
  infos: Map<string, CellInfo>,
): HTMLElement {
  const { expanded } = state;
  const yarnColors = Object.fromEntries((expanded!.pattern.yarns ?? []).map((y) => [y.id, y.color ?? '']));
  const isCurrent = !!position && r.from <= position.row && position.row <= r.to;
  const isDone = !!position && r.to < position.row;
  const rowNumber = isCurrent ? position!.row : r.from;
  const rtl = r.row.side === 'rs';

  const describe = (index: number): string => {
    const found = stitchAt(r.row, index);
    return found ? stitchInstruction(found.section, found.run) : '';
  };
  const key = (index: number): string => `${chart.partId}:${r.from}:${index}`;

  const slots = r.slots.map((slot, j) => {
    const content = slotContent(slot, {
      ...(isCurrent ? { cursor: position!.stitch } : {}),
      show,
      rtl,
      yarnColors,
      key,
    });
    for (const item of slot.items) {
      if (item.kind === 'stitch') {
        infos.set(key(item.index), {
          partId: chart.partId,
          row: rowNumber,
          stitch: item.index,
          head: `Maille ${item.index + 1}${slot.name ? ` · ${slot.name}` : ''}`,
          text: describe(item.index),
        });
      } else {
        const inside = isCurrent && position!.stitch >= item.first && position!.stitch <= item.last;
        infos.set(key(item.first), {
          partId: chart.partId,
          row: rowNumber,
          stitch: inside ? position!.stitch : item.first,
          head: `${item.count} mailles${slot.name ? ` · ${slot.name}` : ''}`,
          text: `Mailles ${item.first + 1} à ${item.last + 1} : ${describe(item.first)}`,
        });
      }
    }
    const column = chart.columns[j];
    const units = r.spansAll || chart.layout === 'physical' ? undefined : column?.units;
    return h(
      'div',
      {
        class: `slot${r.spansAll || chart.layout === 'physical' ? ' slot--all' : ''}`,
        ...(units ? { style: `--n:${units};--pad:${columnPad(j, chart.columns.length, units, slot.units)}` } : {}),
        title: slot.name ? `${slot.name}${slot.repeats > 1 ? ` ×${slot.repeats}` : ''}` : '',
      },
      content,
    );
  });

  const word = r.row.construction === 'round' ? 'tour' : 'rang';
  let sub = `${r.row.liveAfter} m ${rtl ? '←' : '→'}`;
  if (isCurrent && r.times > 1) sub = `${word} ${position!.row - r.from + 1} / ${r.times} · ${sub}`;

  return h(
    'div',
    {
      class: `row${isDone ? ' row--done' : ''}${isCurrent ? ' row--cur' : ''}`,
      attrs: { 'data-row': r.from },
    },
    h(
      'div',
      { class: 'lab', title: r.row.note ?? '' },
      h('b', { text: r.label + (r.times > 1 ? ` · ×${r.times}` : '') }),
      h('br'),
      h('span', { text: sub }),
    ),
    h('div', { class: `cells-row${r.spansAll ? ' cells-row--all' : ''}`, style: `--total:${chart.width};--cols:${Math.max(0, chart.columns.length - 1)}` }, slots),
  );
}

function partBlock(chart: CompactChart, infos: Map<string, CellInfo>): HTMLElement {
  const { project } = state;
  const position =
    project && project.position.partId === chart.partId
      ? { row: project.position.row, stitch: project.position.stitch }
      : undefined;
  const partIndex = state.expanded!.parts.findIndex((p) => p.id === chart.partId);
  const currentIndex = project ? state.expanded!.parts.findIndex((p) => p.id === project.position.partId) : -1;
  const done = currentIndex > partIndex;

  const header = chart.columns.length
    ? h(
        'div',
        { class: 'row row--head' },
        h('div', { class: 'lab' }),
        h(
          'div',
          { class: 'cells-row', style: `--total:${chart.width};--cols:${chart.columns.length - 1}` },
          chart.columns.map((col) => h('div', { class: 'slot hd', style: `--n:${col.units}`, text: col.name ?? '' })),
        ),
      )
    : null;

  // Le premier rang tricoté est en bas, comme sur un diagramme papier.
  const rows = [...chart.rows].reverse().map((r) => rowNode(chart, r, position, infos));
  const part = state.expanded!.parts[partIndex]!;
  const word = chart.construction === 'round' ? 'en rond' : 'en allers et retours';

  return h(
    'section',
    { class: `pblock${done ? ' pblock--done' : ''}`, attrs: { id: `part-${chart.partId}` } },
    h('h3', { text: chart.partName }),
    h('p', {
      class: 'est',
      text: [word, `${part.rows.length} ${chart.construction === 'round' ? 'tours' : 'rangs'}`, `${part.startStitches} → ${part.endStitches} m`, part.note]
        .filter(Boolean)
        .join(' · '),
    }),
    h('div', { class: `chart chart--${chart.layout}`, attrs: { 'data-part': chart.partId } }, header, rows),
  );
}

/** Mini-diagrammes des motifs (A.1, A.2…), vus de l'endroit, rang 1 en bas. */
function motifBlocks(): HTMLElement | null {
  const { expanded } = state;
  const motifs = expanded?.pattern.motifs ?? [];
  if (!expanded || motifs.length === 0) return null;
  return h(
    'section',
    { class: 'motifs' },
    h('h2', { text: 'Motifs' }),
    h(
      'div',
      { class: 'motif-list' },
      motifs.map((motif) => {
        const part = expandMotif(expanded.pattern, motif.id, expanded.size);
        if (!part) return null;
        const chart = buildCompactChart(part, { group: false });
        const rows = [...chart.rows].reverse().map((r) =>
          h(
            'div',
            { class: 'row' },
            h('div', { class: 'lab motif-lab', text: String(r.from) }),
            h(
              'div',
              { class: 'cells-row' },
              r.slots.map((slot) =>
                h('div', { class: 'slot slot--all motif-slot', style: `--n:${chart.width}` }, slotContent(slot, { show: 'symbols', rtl: true })),
              ),
            ),
          ),
        );
        return h(
          'div',
          { class: 'motif card' },
          h('h3', { text: motif.name }),
          motif.note ? h('p', { class: 'small', text: motif.note }) : null,
          h('div', { class: 'chart' }, rows),
        );
      }),
    ),
  );
}

function legend(charts: CompactChart[]): HTMLElement {
  const seen = new Map<string, StitchDef>();
  for (const chart of charts) for (const def of chart.legend) seen.set(def.id, def);
  return h(
    'div',
    { class: 'leg' },
    [...seen.values()]
      .filter((def) => !def.noStitch)
      .map((def) =>
        h(
          'span',
          {},
          cellNode(def, def.symbol, 'sw'),
          h('span', { text: def.label }),
        ),
      ),
    h('span', {}, h('i', { class: 'sw sw--cur' }), h('span', { text: 'Maille en cours' })),
  );
}

/** Centre la maille en cours (horizontalement dans sa partie, verticalement dans la page). */
function centerCurrent(container: HTMLElement, vertical: boolean): void {
  const cur = container.querySelector<HTMLElement>('.row--cur .c.cur');
  const row = container.querySelector<HTMLElement>('.row--cur');
  const scroller = cur?.closest<HTMLElement>('.chart');
  if (cur && scroller) {
    const c = cur.getBoundingClientRect();
    const s = scroller.getBoundingClientRect();
    scroller.scrollLeft += c.left - s.left - s.width / 2 + 75;
  }
  if (vertical && row) row.scrollIntoView({ block: 'center' });
}

function bindTooltip(container: HTMLElement, infos: Map<string, CellInfo>): void {
  const tip = h('div', { class: 'tip', attrs: { role: 'tooltip' } });
  container.appendChild(tip);
  const showTip = (target: HTMLElement): void => {
    const info = infos.get(target.dataset['k'] ?? '');
    if (!info) {
      tip.style.display = 'none';
      return;
    }
    tip.replaceChildren(h('b', { text: info.head }), h('br'), h('span', { text: info.text }));
    tip.style.display = 'block';
    const r = target.getBoundingClientRect();
    const w = tip.offsetWidth;
    const ht = tip.offsetHeight;
    let left = r.left + r.width / 2 + 14;
    let top = r.top - ht - 12;
    if (left + w > innerWidth - 8) left = innerWidth - w - 8;
    if (top < 8) top = r.bottom + 10;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };
  const hide = (): void => {
    tip.style.display = 'none';
  };
  const jump = (target: HTMLElement): void => {
    const info = infos.get(target.dataset['k'] ?? '');
    if (!info) return;
    hide();
    recenter = false;
    setPosition({ partId: info.partId, row: info.row, stitch: info.stitch });
    toast(`Position : maille ${info.stitch + 1}`);
  };

  const parts = container.querySelector<HTMLElement>('.parts')!;
  parts.addEventListener('mouseover', (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-k]');
    if (target) showTip(target);
    else hide();
  });
  parts.addEventListener('mouseleave', hide);
  if (!scrollBound) {
    scrollBound = true;
    addEventListener('scroll', () => document.querySelectorAll<HTMLElement>('.tip').forEach((t) => (t.style.display = 'none')), { passive: true });
  }

  // Double-toucher sur téléphone (le double-clic n'y existe pas).
  let last = { k: '', t: 0 };
  parts.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-k]');
    if (!target) return;
    const k = target.dataset['k']!;
    const now = Date.now();
    if (last.k === k && now - last.t < 450) {
      last = { k: '', t: 0 };
      jump(target);
    } else {
      last = { k, t: now };
      showTip(target);
    }
  });
  parts.addEventListener('dblclick', (event) => event.preventDefault());
}

export function render(container: HTMLElement): void {
  const { expanded, project } = state;
  if (!expanded) {
    container.replaceChildren(h('div', { class: 'empty' }, h('p', { text: 'Ouvrez un modèle.' })));
    return;
  }
  show = getShow();

  // Un nouveau rendu (changement de position) ne doit pas faire sauter la page.
  const keepScroll = new Map<string, number>();
  container.querySelectorAll<HTMLElement>('.chart').forEach((node) => keepScroll.set(node.dataset['part'] ?? '', node.scrollLeft));
  const keepY = scrollY;
  if (location.hash !== lastHash) recenter = true;
  lastHash = location.hash;

  const charts = expanded.parts.filter((p) => p.rows.length > 0).map((p) => buildCompactChart(p));
  const infos = new Map<string, CellInfo>();
  const position = project ? (() => {
    const chart = charts.find((c) => c.partId === project.position.partId);
    const r = chart && compactRowOf(chart, project.position.row);
    return chart && r ? `${chart.partName} · ${r.row.construction === 'round' ? 'tour' : 'rang'} ${project.position.row} · maille ${project.position.stitch + 1}` : '';
  })() : '';

  const parts = h('div', { class: 'parts', style: `--u:${cell}px` }, charts.map((c) => partBlock(c, infos)));
  const motifs = motifBlocks();

  container.replaceChildren(
    h(
      'header',
      { class: 'doc-head' },
      h('h1', { text: 'Le diagramme' }),
      h('p', {
        class: 'muted',
        text:
          'Chaque carré est une maille, numérotée dans l’ordre du tricot. Les séries de plus de 10 mailles régulières sont dessinées avec 5 carrés, et les rangs identiques sont regroupés (×n). Rangs endroit et tours : de droite à gauche ; rangs envers : de gauche à droite.',
      }),
      h(
        'div',
        { class: 'toolbar' },
        h(
          'label',
          { class: 'field field--inline' },
          'Aller à ',
          h(
            'select',
            {
              on: {
                change: (event) => {
                  const id = (event.target as HTMLSelectElement).value;
                  document.getElementById(`part-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
                },
              },
            },
            charts.map((c) => h('option', { text: c.partName, attrs: { value: c.partId, selected: c.partId === project?.position.partId } })),
          ),
        ),
        h(
          'div',
          { class: 'seg', attrs: { role: 'group', 'aria-label': 'Contenu des carrés' } },
          (
            [
              ['numbers', 'Numéros'],
              ['symbols', 'Symboles'],
            ] as const
          ).map(([value, label]) =>
            h('button', {
              class: `seg-btn${show === value ? ' seg-btn--on' : ''}`,
              text: label,
              attrs: { 'aria-pressed': show === value ? 'true' : 'false' },
              on: {
                click: () => {
                  show = value;
                  setShow(value);
                  render(container);
                },
              },
            }),
          ),
        ),
        h(
          'label',
          { class: 'field field--inline' },
          'Carrés ',
          h(
            'select',
            {
              on: {
                change: (event) => {
                  cell = Number((event.target as HTMLSelectElement).value);
                  setPref(PREF_CELL, String(cell));
                  render(container);
                },
              },
            },
            [16, 22, 28].map((size) =>
              h('option', { text: size === 16 ? 'petits' : size === 22 ? 'moyens' : 'grands', attrs: { value: size, selected: size === cell } }),
            ),
          ),
        ),
        project
          ? h('button', { class: 'btn', text: 'Voir ma position', on: { click: () => centerCurrent(container, true) } })
          : null,
      ),
      position ? h('p', { class: 'where-line' }, 'Vous êtes à : ', h('b', { text: position })) : null,
    ),
    legend(charts),
    ...(motifs ? [motifs] : []),
    parts,
    h('p', {
      class: 'small',
      text: 'Survolez ou touchez un carré pour lire ce qu’il faut faire ; double-cliquez (ou touchez deux fois) pour vous placer sur cette maille.',
    }),
  );
  bindTooltip(container, infos);

  if (recenter) {
    recenter = false;
    requestAnimationFrame(() => centerCurrent(container, true));
  } else {
    container.querySelectorAll<HTMLElement>('.chart').forEach((node) => {
      node.scrollLeft = keepScroll.get(node.dataset['part'] ?? '') ?? 0;
    });
    scrollTo({ top: keepY });
  }
}
