/**
 * Dessin des lignes de diagramme, partagé par l'onglet Diagramme et le mode
 * suivi : mêmes carrés colorés numérotés, mêmes séries résumées en 5 carrés,
 * même marqueur safran sur la maille en cours.
 */

import type { CompactSlot, StitchDef } from '../engine/index.js';
import { cellLook } from './cells.js';
import { h } from './dom.js';

export type Show = 'numbers' | 'symbols';

const PREF_SHOW = 'opentricot:chartShow';

/** Numéros ou symboles dans les carrés : un seul réglage pour tout l'appli. */
export function getShow(): Show {
  try {
    return localStorage.getItem(PREF_SHOW) === 'symbols' ? 'symbols' : 'numbers';
  } catch {
    return 'numbers';
  }
}

export function setShow(value: Show): void {
  try {
    localStorage.setItem(PREF_SHOW, value);
  } catch {
    /* stockage indisponible : réglage gardé pour cette session */
  }
}

export function cellNode(def: StitchDef, text: string, classes: string, yarnColor?: string, units = 1): HTMLElement {
  const look = cellLook(def, yarnColor);
  const style = [units > 1 ? `--w:${units}` : '', look.style].filter(Boolean).join(';');
  const cls = ['c', look.classes, units > 1 ? 'c--wide' : '', classes].filter(Boolean).join(' ');
  return h('div', { class: cls, text, ...(style ? { style } : {}) });
}

export interface SlotOptions {
  /** Maille en cours si ce rang est le rang en cours. */
  cursor?: number;
  show: Show;
  /** Le rang se lit de droite à gauche (rang endroit, tour). */
  rtl: boolean;
  yarnColors?: Record<string, string>;
  /** Clé posée sur chaque carré (infobulle, saut de position). */
  key?: (index: number) => string;
}

/** Les carrés d'une section, de gauche à droite. */
export function slotContent(slot: CompactSlot, options: SlotOptions): HTMLElement[] {
  const { cursor, show, rtl } = options;
  const current = cursor !== undefined;
  const content: HTMLElement[] = [];
  for (const item of slot.items) {
    if (item.kind === 'stitch') {
      const done = current && item.index < cursor;
      const cur = current && item.index === cursor;
      const text = show === 'numbers' ? String(item.index + 1) : item.def.symbol;
      const node = cellNode(
        item.def,
        text,
        `${done ? 'done' : ''}${cur ? ' cur' : ''}`,
        item.yarn ? options.yarnColors?.[item.yarn] || undefined : undefined,
        item.units,
      );
      if (options.key) node.dataset['k'] = options.key(item.index);
      content.push(node);
    } else {
      const inside = current && cursor >= item.first && cursor <= item.last;
      const allDone = current && cursor > item.last;
      const left = rtl ? item.last : item.first;
      const right = rtl ? item.first : item.last;
      const label = inside ? `${cursor - item.first + 1} / ${item.count}` : `${item.count} m`;
      const cells = item.samples.map((def, k) => {
        let text = '·';
        if (show === 'symbols') text = k === 2 ? '…' : def.symbol;
        else if (k === 0) text = String(left + 1);
        else if (k === 4) text = String(right + 1);
        else if (k === 2 && inside) text = String(cursor + 1);
        const node = cellNode(def, text, `${allDone ? 'done' : ''}${inside && k === 2 ? ' cur' : ''}`);
        if (options.key) node.dataset['k'] = options.key(item.first);
        // Maille visée quand on touche ce carré : les bouts portent leur numéro.
        node.dataset['i'] = String(k === 0 ? left : k === 4 ? right : inside ? cursor : item.first);
        return node;
      });
      content.push(
        h(
          'div',
          { class: `grp${inside ? ' grp--cur' : ''}` },
          h('div', { class: 'gl', text: label }),
          h('div', { class: 'cells' }, cells),
        ),
      );
    }
  }
  return content;
}
