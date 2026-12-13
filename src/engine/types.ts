/**
 * Modèle sémantique du format `.tricot` (fichier `pattern.json`).
 *
 * Une seule source de vérité : le diagramme, les explications rang par rang,
 * le PDF et le mode suivi sont tous générés depuis ces structures.
 */

export const SCHEMA_VERSION = '0.1.0';

/** Identifiant de taille (ex. « s », « xxl »). */
export type SizeId = string;

/** Expression arithmétique évaluée par `evalExpr` (ex. `"30 + 2*t"`). */
export interface Expr {
  expr: string;
}

/**
 * Un nombre de mailles : constant, dépendant de la taille, ou calculé.
 * `{ "s": 88, "xxl": 120 }` donne une valeur par taille.
 */
export type Count = number | Record<SizeId, number> | Expr;

export interface Size {
  id: SizeId;
  label: string;
}

/** Échantillon : nombre de mailles / rangs pour 10 cm. */
export interface Gauge {
  stitches: number;
  rows: number;
  /** Côté du carré d'échantillon, en cm (10 par défaut). */
  over?: number;
  pattern?: string;
}

export interface Yarn {
  id: string;
  label: string;
  /** Couleur d'affichage (diagramme, jacquard). */
  color?: string;
}

export type StitchCategory =
  | 'base'
  | 'decrease'
  | 'increase'
  | 'cable'
  | 'edge'
  | 'hold'
  | 'other';

/**
 * Définition d'un type de maille.
 *
 * `consumes` / `produces` sont la clé de la validation : à chaque rang, la
 * somme des `consumes` doit correspondre aux mailles disponibles, et la somme
 * des `produces` donne le nouveau compte de mailles.
 */
export interface StitchDef {
  id: string;
  /** Nom complet (« maille endroit »). */
  label: string;
  /** Abréviation utilisée dans les explications (« m end. »). */
  abbr: string;
  /** Abréviation au pluriel, si elle diffère (« jetés »). */
  abbrPlural?: string;
  /** Symbole du diagramme. */
  symbol: string;
  /** Mailles prises sur le rang précédent. */
  consumes: number;
  /** Mailles obtenues sur le rang en cours. */
  produces: number;
  /** Largeur en cases du diagramme (défaut : max(consumes, produces)). */
  width?: number;
  /** Mailles mises en attente (+) ou reprises (−). */
  heldDelta?: number;
  category: StitchCategory;
  /** Instruction affichée en mode suivi, maille par maille. */
  description?: string;
  /** Couleur de la case du diagramme. */
  color?: string;
  /** Case « pas de maille » (grisée). */
  noStitch?: boolean;
}

/** Une suite de mailles identiques (« 30 m end. »). */
export interface Run {
  /** Identifiant d'un type de maille (catalogue standard ou `stitches`). */
  stitch: string;
  /** Nombre de mailles (1 par défaut). */
  count?: Count;
  /** Précision affichée en mode suivi (« glisser 2 m sur l'aiguille à torsades »). */
  note?: string;
  /** Fil / couleur (jacquard). */
  yarn?: string;
  /** Réserve de mailles en attente visée par cette maille. */
  pool?: string;
}

/** Un groupe de mailles nommé à l'intérieur d'un rang (« Devant », « Raglan »). */
export interface Section {
  name?: string;
  runs: Run[];
  /** Répétition du motif de la section (1 par défaut). */
  repeat?: Count;
}

/** Un rang (ou tour), éventuellement répété tel quel. */
export interface RowGroup {
  id?: string;
  /** Étiquette personnalisée, sinon « Rang n » / « Tour n ». */
  label?: string;
  /** Nombre de rangs identiques consécutifs (1 par défaut). */
  repeat?: Count;
  /** Endroit / envers. Déduit automatiquement si absent. */
  side?: 'rs' | 'ws';
  /** Texte du modèle pour ce rang. */
  note?: string;
  /** Rang raccourci : ne consomme pas tout le rang précédent. */
  shortRow?: boolean;
  sections: Section[];
}

/** Une séquence de rangs répétée en bloc (« répéter ces 2 tours 12 fois »). */
export interface RowLoop {
  id?: string;
  label?: string;
  note?: string;
  repeat: Count;
  /** Nom de la variable exposée aux expressions (index 0 au premier passage). */
  var?: string;
  rows: RowNode[];
}

export type RowNode = RowGroup | RowLoop;

export function isRowLoop(node: RowNode): node is RowLoop {
  return Array.isArray((node as RowLoop).rows);
}

/** Une partie de l'ouvrage (encolure, empiècement, dos, manche…). */
export interface Part {
  id: string;
  name: string;
  /** À plat (allers-retours) ou en rond. */
  construction: 'flat' | 'round';
  /** Mailles vivantes au début. Par défaut : fin de la partie précédente. */
  startStitches?: Count;
  /** Reprend le compte de mailles de cette partie plutôt que de la précédente. */
  startFrom?: string;
  /** Côté du premier rang (parties à plat, « rs » par défaut). */
  firstSide?: 'rs' | 'ws';
  note?: string;
  rows: RowNode[];
}

export interface Pattern {
  format: 'tricot';
  schemaVersion: string;
  id: string;
  title: string;
  /** Au moins une taille. Les modèles sans gradation en déclarent une seule. */
  sizes: Size[];
  gauge?: Gauge;
  yarns?: Yarn[];
  /** Variables réutilisables dans les expressions, valeur par taille. */
  variables?: Record<string, Count>;
  /** Types de mailles ajoutés ou redéfinis par rapport au catalogue standard. */
  stitches?: StitchDef[];
  parts: Part[];
}

/** `meta.json` : tout ce qui n'est pas la mécanique du tricot. */
export interface PatternMeta {
  title?: string;
  author?: string;
  /** Identifiant SPDX ou Creative Commons (« CC-BY-SA-4.0 »). */
  license?: string;
  description?: string;
  language?: string;
  created?: string;
  modified?: string;
  tags?: string[];
  yarn?: string;
  needles?: string;
  notions?: string;
  /** Mesures finies par taille : `{ "poitrine": { "xxl": 132 } }`, en cm. */
  measurements?: Record<string, Record<SizeId, number>>;
  images?: string[];
  source?: string;
}

/** Le contenu complet d'un fichier `.tricot`. */
export interface TricotFile {
  pattern: Pattern;
  meta: PatternMeta;
  images?: Record<string, Uint8Array>;
}
