/**
 * Catalogue standard des types de mailles.
 *
 * Un modèle peut ajouter ou redéfinir des types via `pattern.stitches`
 * (torsades, points fantaisie, symboles maison).
 */

import type { StitchDef } from './types.js';

const defs: StitchDef[] = [
  // --- points de base -----------------------------------------------------
  {
    id: 'k',
    wrongSide: 'p',
    label: 'maille endroit',
    abbr: 'm end.',
    symbol: '',
    consumes: 1,
    produces: 1,
    category: 'base',
    description: '1 maille à l’endroit',
  },
  {
    id: 'p',
    wrongSide: 'k',
    label: 'maille envers',
    abbr: 'm env.',
    symbol: '–',
    consumes: 1,
    produces: 1,
    category: 'base',
    description: '1 maille à l’envers',
  },
  {
    id: 'ktbl',
    wrongSide: 'ptbl',
    label: 'maille endroit par le brin arrière',
    abbr: 'm end. tbr',
    symbol: '⊥',
    consumes: 1,
    produces: 1,
    category: 'base',
    description: '1 maille à l’endroit, piquée dans le brin arrière',
  },
  {
    id: 'ptbl',
    wrongSide: 'ktbl',
    label: 'maille envers par le brin arrière',
    abbr: 'm env. tbr',
    symbol: '⊤',
    consumes: 1,
    produces: 1,
    category: 'base',
    description: '1 maille à l’envers, piquée dans le brin arrière',
  },
  {
    id: 'sl',
    label: 'maille glissée',
    abbr: 'm gliss.',
    symbol: 'V',
    consumes: 1,
    produces: 1,
    category: 'base',
    description: 'Glisser 1 maille sans la tricoter',
  },

  // --- augmentations ------------------------------------------------------
  {
    id: 'yo',
    label: 'jeté',
    abbr: 'jeté',
    abbrPlural: 'jetés',
    symbol: '○',
    consumes: 0,
    produces: 1,
    category: 'increase',
    description: '1 jeté (passer le fil sur l’aiguille)',
  },
  {
    id: 'yo_tbl',
    label: 'jeté tricoté par le brin arrière',
    abbr: 'jeté tbr',
    abbrPlural: 'jetés tbr',
    symbol: '⊘',
    consumes: 0,
    produces: 1,
    category: 'increase',
    description: '1 jeté, à tricoter par le brin arrière au rang suivant (trou fermé)',
  },
  {
    id: 'm1l',
    label: 'augmentation intercalée inclinée à gauche',
    abbr: 'aug. int. g.',
    symbol: '◺',
    consumes: 0,
    produces: 1,
    category: 'increase',
    description:
      'Relever le fil entre 2 mailles par l’avant et le tricoter à l’endroit par le brin arrière',
  },
  {
    id: 'm1r',
    label: 'augmentation intercalée inclinée à droite',
    abbr: 'aug. int. d.',
    symbol: '◹',
    consumes: 0,
    produces: 1,
    category: 'increase',
    description:
      'Relever le fil entre 2 mailles par l’arrière et le tricoter à l’endroit par le brin avant',
  },
  {
    id: 'kfb',
    label: 'augmentation dans la maille',
    abbr: '1 aug.',
    symbol: '⋎',
    consumes: 1,
    produces: 2,
    category: 'increase',
    description: '1 maille à l’endroit par le brin avant, puis par le brin arrière',
  },

  // --- diminutions --------------------------------------------------------
  {
    id: 'k2tog',
    wrongSide: 'p2tog',
    label: '2 mailles ensemble à l’endroit',
    abbr: '2 m ens. end.',
    symbol: '/',
    consumes: 2,
    produces: 1,
    category: 'decrease',
    description: 'Tricoter 2 mailles ensemble à l’endroit (penche à droite)',
  },
  {
    id: 'ssk',
    label: 'surjet simple',
    abbr: 'surj. s.',
    symbol: '\\',
    consumes: 2,
    produces: 1,
    category: 'decrease',
    description:
      'Glisser 2 mailles une à une à l’endroit, les remettre sur l’aiguille gauche et les tricoter ensemble par le brin arrière (penche à gauche)',
  },
  {
    id: 'k3tog',
    label: '3 mailles ensemble à l’endroit',
    abbr: '3 m ens. end.',
    symbol: '⫽',
    consumes: 3,
    produces: 1,
    category: 'decrease',
    description: 'Tricoter 3 mailles ensemble à l’endroit',
  },
  {
    id: 'cdd',
    label: 'surjet double centré',
    abbr: 'surj. d.',
    symbol: '∧',
    consumes: 3,
    produces: 1,
    category: 'decrease',
    description:
      'Glisser 2 mailles ensemble à l’endroit, tricoter 1 maille endroit, passer les 2 mailles glissées par-dessus',
  },
  {
    id: 'p2tog',
    wrongSide: 'k2tog',
    label: '2 mailles ensemble à l’envers',
    abbr: '2 m ens. env.',
    symbol: '∩',
    consumes: 2,
    produces: 1,
    category: 'decrease',
    description: 'Tricoter 2 mailles ensemble à l’envers',
  },

  // --- bords et mailles en attente ----------------------------------------
  {
    id: 'co',
    label: 'maille montée',
    abbr: 'm montée',
    abbrPlural: 'm montées',
    symbol: '◡',
    consumes: 0,
    produces: 1,
    category: 'edge',
    description: 'Monter 1 maille',
  },
  {
    id: 'bo',
    label: 'maille rabattue',
    abbr: 'm rabattue',
    abbrPlural: 'm rabattues',
    symbol: '▬',
    consumes: 1,
    produces: 0,
    category: 'edge',
    description: 'Rabattre 1 maille',
  },
  {
    id: 'pu',
    label: 'maille relevée',
    abbr: 'm relevée',
    abbrPlural: 'm relevées',
    symbol: '∪',
    consumes: 0,
    produces: 1,
    category: 'edge',
    description: 'Relever et tricoter 1 maille sur le bord',
  },
  {
    id: 'hold',
    label: 'maille mise en attente',
    abbr: 'm en attente',
    symbol: '⌒',
    consumes: 1,
    produces: 0,
    heldDelta: 1,
    category: 'hold',
    description: 'Mettre 1 maille en attente (fil auxiliaire ou arrêt-mailles)',
  },
  {
    id: 'resume',
    label: 'maille reprise',
    abbr: 'm reprise',
    abbrPlural: 'm reprises',
    symbol: '⌣',
    consumes: 0,
    produces: 1,
    heldDelta: -1,
    category: 'hold',
    description: 'Reprendre 1 maille mise en attente',
  },
  {
    id: 'nostitch',
    label: 'pas de maille',
    abbr: '',
    symbol: '',
    consumes: 0,
    produces: 0,
    category: 'other',
    noStitch: true,
    description: 'Case vide du diagramme : aucune maille à tricoter',
  },
];

/** Catalogue standard, indexé par identifiant. */
export const STANDARD_STITCHES: ReadonlyMap<string, StitchDef> = new Map(
  defs.map((d) => [d.id, d]),
);

/** Nombre de cases occupées par la maille dans le diagramme. */
export function stitchWidth(def: StitchDef): number {
  return def.width ?? Math.max(1, def.consumes, def.produces);
}

/**
 * Catalogue d'un modèle : standard + définitions propres au modèle
 * (celles-ci l'emportent sur les standards de même identifiant).
 */
export function stitchCatalog(custom?: StitchDef[]): Map<string, StitchDef> {
  const map = new Map(STANDARD_STITCHES);
  for (const def of custom ?? []) map.set(def.id, def);
  return map;
}

/**
 * Couleurs du diagramme, par type de maille.
 *
 * Les couleurs complètent les symboles, elles ne les remplacent jamais
 * (daltonisme) : chaque case garde son symbole ou son numéro.
 * `fill` absent : maille ordinaire, dessinée avec la couleur neutre du thème.
 */
export interface StitchColors {
  fill?: string;
  ink?: string;
  /** Hachures (mailles mises en attente ou reprises). */
  hatch?: boolean;
  /** Pastille dans le coin (jeté à tricoter par le brin arrière). */
  dot?: 'hollow' | 'solid';
  /** Case neutre, un ton plus foncé (maille envers). */
  tone?: 'purl';
}

const COLOR_BY_ID: Record<string, StitchColors> = {
  // Envers un ton plus foncé que l'endroit : les côtes se lisent même sans symbole.
  p: { tone: 'purl' },
  ptbl: { tone: 'purl' },
  yo: { fill: '#EF9F27', ink: '#412402' },
  yo_tbl: { fill: '#FAC775', ink: '#633806', dot: 'hollow' },
  co: { fill: '#5DCAA5', ink: '#04342C' },
  pu: { fill: '#85B7EB', ink: '#042C53' },
  bo: { fill: '#F09595', ink: '#501313' },
  hold: { fill: '#C8C6BE', ink: '#2C2C2A', hatch: true },
  resume: { fill: '#C8C6BE', ink: '#2C2C2A', hatch: true },
};

const COLOR_BY_CATEGORY: Partial<Record<StitchDef['category'], StitchColors>> = {
  increase: { fill: '#97C459', ink: '#173404' },
  decrease: { fill: '#F0997B', ink: '#4A1B0C' },
  cable: { fill: '#AFA9EC', ink: '#26215C' },
  hold: { fill: '#C8C6BE', ink: '#2C2C2A', hatch: true },
};

/** Texte lisible (clair ou foncé) sur une couleur de fond `#rrggbb`. */
export function inkOn(fill: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(fill.trim());
  if (!m) return '#1d1f23';
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x!, 16) / 255) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55 ? '#1d1f23' : '#f8f7f4';
}

/** Couleurs d'une case : couleur du modèle, sinon palette standard. */
export function stitchColors(def: StitchDef, yarnColor?: string): StitchColors {
  if (def.noStitch) return {};
  const fill = yarnColor ?? def.color;
  if (fill) return { fill, ink: inkOn(fill) };
  return COLOR_BY_ID[def.id] ?? COLOR_BY_CATEGORY[def.category] ?? {};
}
