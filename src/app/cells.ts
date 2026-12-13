/** Couleurs des cases (diagramme, mode suivi, légende) : classes CSS + style. */

import { stitchColors, type StitchDef } from '../engine/index.js';
import { h } from './dom.js';

export function cellLook(def: StitchDef | undefined, yarnColor?: string): { classes: string; style: string } {
  if (!def) return { classes: 'c--plain', style: '' };
  const colors = stitchColors(def, yarnColor);
  const classes = [
    def.noStitch ? 'c--none' : colors.fill || colors.hatch ? '' : 'c--plain',
    colors.tone === 'purl' ? 'c--purl' : '',
    colors.hatch ? 'c--hatch' : '',
    colors.dot ? `c--dot-${colors.dot}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const style = [colors.fill && !colors.hatch ? `background:${colors.fill}` : '', colors.ink ? `color:${colors.ink}` : '']
    .filter(Boolean)
    .join(';');
  return { classes, style };
}

/** Case de légende : couleur du diagramme + symbole standard. */
export function legendCell(def: StitchDef): HTMLElement {
  const look = cellLook(def);
  return h('span', { class: `c ${look.classes}`, text: def.symbol, ...(look.style ? { style: look.style } : {}) });
}
