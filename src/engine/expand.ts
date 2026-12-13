/**
 * Déroulement du modèle : transforme le modèle sémantique (avec ses
 * répétitions et ses expressions) en rangs concrets pour une taille donnée.
 *
 * Tout le reste — explications, diagramme, PDF, mode suivi — part d'ici.
 */

import type {
  Motif,
  Part,
  Run,
  Pattern,
  RowGroup,
  RowNode,
  Section,
  SizeId,
  StitchDef,
} from './types.js';
import { isRowLoop } from './types.js';
import { ExprError, resolveCount, resolveVariables, type Scope } from './counts.js';
import { stitchCatalog, stitchWidth } from './stitches.js';

/** Limite de sécurité contre un modèle qui demanderait des millions de rangs. */
export const MAX_ROWS = 20000;

export type IssueSeverity = 'error' | 'warning';

export interface Issue {
  severity: IssueSeverity;
  message: string;
  partId?: string;
  rowNumber?: number;
  size?: SizeId;
}

/** Rang d'un motif d'où vient une série (« A.1, rang 3 »). */
export interface MotifRef {
  id: string;
  name: string;
  /** Rang du motif (1-based). */
  row: number;
  /** Numéro de l'occurrence du motif dans le rang (plusieurs A.1 dans un tour). */
  occurrence: number;
}

export interface ExpandedRun {
  stitchId: string;
  /** Le geste à faire (instruction du mode suivi, explications, comptes). */
  def: StitchDef;
  /**
   * L'aspect vu de l'endroit, pour le diagramme : sur un rang envers, une
   * maille endroit se dessine comme une maille envers (`wrongSide`).
   */
  look: StitchDef;
  motif?: MotifRef;
  count: number;
  note?: string;
  yarn?: string;
  pool?: string;
  /** Index de la première maille de la série dans le rang (0 au début du rang). */
  firstIndex: number;
  /** Index de la section qui contient la série. */
  sectionIndex: number;
  /** Index de la série dans le rang. */
  runIndex: number;
}

export interface ExpandedSection {
  name?: string;
  runs: ExpandedRun[];
  /** Nombre de mailles à tricoter dans la section. */
  stitchCount: number;
  firstIndex: number;
  /** Largeur en cases du diagramme. */
  cells: number;
  /** Rang de cette occurrence si la section est répétée (1 à repeatCount). */
  repeatIndex: number;
  repeatCount: number;
}

export interface ExpandedRow {
  /** Identifiant stable : `partId:numéro`. */
  key: string;
  partId: string;
  partName: string;
  construction: 'flat' | 'round';
  /** Numéro du rang dans la partie (1-based). */
  number: number;
  label: string;
  side: 'rs' | 'ws';
  note?: string;
  shortRow: boolean;
  sections: ExpandedSection[];
  /** Nombre de mailles à tricoter (= nombre de gestes du mode suivi). */
  stitchCount: number;
  consumes: number;
  produces: number;
  liveBefore: number;
  liveAfter: number;
  groupId?: string;
}

export interface ExpandedPart {
  id: string;
  name: string;
  construction: 'flat' | 'round';
  note?: string;
  startStitches: number;
  endStitches: number;
  rows: ExpandedRow[];
}

export interface ExpandedPattern {
  pattern: Pattern;
  size: SizeId;
  parts: ExpandedPart[];
  catalog: Map<string, StitchDef>;
  issues: Issue[];
  /** Mailles laissées en attente à la fin, par réserve. */
  held: Record<string, number>;
  /** Nombre total de rangs. */
  rowCount: number;
}

interface Ctx {
  size: SizeId;
  base: Record<string, number>;
  catalog: Map<string, StitchDef>;
  issues: Issue[];
  held: Map<string, number>;
  rows: ExpandedRow[];
  part: Part;
  motifs: Map<string, Motif>;
  live: number;
  nextSide: 'rs' | 'ws';
  truncated: boolean;
}

function addIssue(ctx: Ctx, severity: IssueSeverity, message: string, rowNumber?: number): void {
  ctx.issues.push({
    severity,
    message,
    partId: ctx.part.id,
    size: ctx.size,
    ...(rowNumber === undefined ? {} : { rowNumber }),
  });
}

function count(ctx: Ctx, value: Parameters<typeof resolveCount>[0], scope: Scope, what: string, rowNumber?: number): number {
  try {
    const n = resolveCount(value, ctx.size, scope);
    if (!Number.isInteger(n)) {
      addIssue(ctx, 'warning', `${what} : ${n} n'est pas un nombre entier de mailles, arrondi à ${Math.round(n)}.`, rowNumber);
      return Math.round(n);
    }
    return n;
  } catch (err) {
    const message = err instanceof ExprError ? err.message : String(err);
    addIssue(ctx, 'error', `${what} : ${message}`, rowNumber);
    return 0;
  }
}

function expandSections(
  ctx: Ctx,
  sections: Section[],
  scope: Scope,
  rowNumber: number,
  side: 'rs' | 'ws',
): { sections: ExpandedSection[]; stitchCount: number; consumes: number; produces: number } {
  const out: ExpandedSection[] = [];
  let index = 0;
  let consumes = 0;
  let produces = 0;
  let runIndex = 0;
  let occurrence = 0;

  /** Aspect vu de l'endroit : seul un rang envers change le dessin. */
  const lookOf = (def: StitchDef): StitchDef =>
    side === 'ws' && def.wrongSide ? (ctx.catalog.get(def.wrongSide) ?? def) : def;

  sections.forEach((section, sectionSpecIndex) => {
    const repeats = Math.max(0, count(ctx, section.repeat, scope, `Section « ${section.name ?? sectionSpecIndex + 1} »`, rowNumber));
    for (let r = 0; r < repeats; r++) {
      const runs: ExpandedRun[] = [];
      const firstIndex = index;
      let cells = 0;

      const pushRun = (run: Run, stitchId: string, n: number, motif?: MotifRef): void => {
        const def = ctx.catalog.get(stitchId);
        if (!def) {
          addIssue(ctx, 'error', `Type de maille inconnu : « ${stitchId} ».`, rowNumber);
          return;
        }
        if (n === 0) return;
        runs.push({
          stitchId,
          def,
          look: lookOf(def),
          ...(motif === undefined ? {} : { motif }),
          count: n,
          ...(run.note === undefined ? {} : { note: run.note }),
          ...(run.yarn === undefined ? {} : { yarn: run.yarn }),
          ...(run.pool === undefined ? {} : { pool: run.pool }),
          firstIndex: index,
          sectionIndex: out.length,
          runIndex: runIndex++,
        });
        index += n;
        consumes += def.consumes * n;
        produces += def.produces * n;
        cells += stitchWidth(def) * n;
        if (def.heldDelta) {
          const pool = run.pool ?? 'default';
          ctx.held.set(pool, (ctx.held.get(pool) ?? 0) + def.heldDelta * n);
        }
      };

      for (const run of section.runs) {
        if (run.motif !== undefined) {
          const motif = ctx.motifs.get(run.motif);
          if (!motif) {
            addIssue(ctx, 'error', `Motif inconnu : « ${run.motif} ».`, rowNumber);
            continue;
          }
          const motifRow = count(ctx, run.row ?? 1, scope, `Rang du motif « ${motif.name} »`, rowNumber);
          const spec = motif.rows[motifRow - 1];
          if (!spec) {
            addIssue(ctx, 'error', `Le motif « ${motif.name} » n'a pas de rang ${motifRow} (${motif.rows.length} rangs).`, rowNumber);
            continue;
          }
          const times = Math.max(0, count(ctx, run.count, scope, `Répétition du motif « ${motif.name} »`, rowNumber));
          // Le motif est écrit sur l'endroit : sur un rang envers, on le lit
          // dans l'autre sens et chaque maille devient son équivalent envers.
          const motifRuns = side === 'ws' ? [...spec.runs].reverse() : spec.runs;
          for (let t = 0; t < times; t++) {
            const ref: MotifRef = { id: motif.id, name: motif.name, row: motifRow, occurrence: ++occurrence };
            for (const motifRun of motifRuns) {
              if (motifRun.motif !== undefined || motifRun.stitch === undefined) {
                addIssue(ctx, 'error', `Motif « ${motif.name} » : les motifs ne s'imbriquent pas, chaque série doit être une maille.`, rowNumber);
                continue;
              }
              const def = ctx.catalog.get(motifRun.stitch);
              const stitchId = side === 'ws' && def?.wrongSide ? def.wrongSide : motifRun.stitch;
              const n = Math.max(0, count(ctx, motifRun.count, scope, `Motif « ${motif.name} », rang ${motifRow}`, rowNumber));
              pushRun({ ...motifRun, ...(run.note === undefined ? {} : { note: run.note }) }, stitchId, n, ref);
            }
          }
          continue;
        }
        if (run.stitch === undefined) {
          addIssue(ctx, 'error', 'Une série doit indiquer une maille (« stitch ») ou un motif (« motif »).', rowNumber);
          continue;
        }
        const label = ctx.catalog.get(run.stitch)?.label ?? run.stitch;
        const n = Math.max(0, count(ctx, run.count, scope, `Série « ${label} »`, rowNumber));
        pushRun(run, run.stitch, n);
      }
      out.push({
        ...(section.name === undefined ? {} : { name: section.name }),
        runs,
        stitchCount: index - firstIndex,
        firstIndex,
        cells,
        repeatIndex: r + 1,
        repeatCount: repeats,
      });
    }
  });

  return { sections: out, stitchCount: index, consumes, produces };
}

function expandGroup(ctx: Ctx, group: RowGroup, loopScope: Scope): void {
  const repeats = Math.max(
    0,
    count(ctx, group.repeat, { ...ctx.base, ...loopScope, live: ctx.live }, `Répétition du rang « ${group.label ?? group.id ?? '?'} »`),
  );

  for (let rep = 0; rep < repeats; rep++) {
    if (ctx.rows.length >= MAX_ROWS) {
      if (!ctx.truncated) {
        ctx.truncated = true;
        addIssue(ctx, 'error', `Modèle tronqué : plus de ${MAX_ROWS} rangs.`);
      }
      return;
    }
    const number = ctx.rows.length + 1;
    const scope: Scope = {
      ...ctx.base,
      ...loopScope,
      live: ctx.live,
      rep,
      row: number,
    };
    const side: 'rs' | 'ws' = ctx.part.construction === 'round' ? 'rs' : (group.side ?? ctx.nextSide);
    if (ctx.part.construction === 'flat') ctx.nextSide = side === 'rs' ? 'ws' : 'rs';

    const label = rowLabel(ctx.part, number, group, repeats);
    const { sections, stitchCount, consumes, produces } = expandSections(ctx, group.sections, scope, number, side);
    const liveBefore = ctx.live;
    const shortRow = group.shortRow === true;

    if (!shortRow && consumes !== liveBefore) {
      addIssue(
        ctx,
        'error',
        `${label} : ${consumes} maille(s) utilisée(s) pour ${liveBefore} maille(s) disponible(s).`,
        number,
      );
    }
    if (shortRow && consumes > liveBefore) {
      addIssue(
        ctx,
        'error',
        `${label} : rang raccourci de ${consumes} mailles, seulement ${liveBefore} disponibles.`,
        number,
      );
    }

    const liveAfter = liveBefore - consumes + produces;
    ctx.rows.push({
      key: `${ctx.part.id}:${number}`,
      partId: ctx.part.id,
      partName: ctx.part.name,
      construction: ctx.part.construction,
      number,
      label,
      side,
      ...(group.note === undefined ? {} : { note: group.note }),
      shortRow,
      sections,
      stitchCount,
      consumes,
      produces,
      liveBefore,
      liveAfter,
      ...(group.id === undefined ? {} : { groupId: group.id }),
    });
    ctx.live = liveAfter;
  }
}

function rowLabel(part: Part, number: number, group: RowGroup, repeats: number): string {
  const word = part.construction === 'round' ? 'Tour' : 'Rang';
  if (!group.label) return `${word} ${number}`;
  // Une étiquette sur un groupe répété s'appliquerait à l'identique à chaque
  // rang : on garde le numéro pour que le mode suivi reste lisible.
  return repeats > 1 ? `${group.label} (${word.toLowerCase()} ${number})` : group.label;
}

function expandNodes(ctx: Ctx, nodes: RowNode[], loopScope: Scope): void {
  for (const node of nodes) {
    if (ctx.truncated) return;
    if (isRowLoop(node)) {
      const times = Math.max(
        0,
        count(ctx, node.repeat, { ...ctx.base, ...loopScope, live: ctx.live }, `Répétition « ${node.label ?? node.id ?? '?'} »`),
      );
      for (let i = 0; i < times; i++) {
        const scope: Scope = { ...loopScope, i, n: times };
        if (node.var) (scope as Record<string, number>)[node.var] = i;
        expandNodes(ctx, node.rows, scope);
        if (ctx.truncated) return;
      }
    } else {
      expandGroup(ctx, node, loopScope);
    }
  }
}

/** Déroule le modèle pour une taille : la base de tous les rendus. */
export function expandPattern(pattern: Pattern, sizeId?: SizeId): ExpandedPattern {
  const size = sizeId ?? pattern.sizes[0]?.id ?? 'unique';
  const catalog = stitchCatalog(pattern.stitches);
  const issues: Issue[] = [];
  const held = new Map<string, number>();

  let base: Record<string, number> = {};
  try {
    base = resolveVariables(pattern.variables, size);
  } catch (err) {
    issues.push({ severity: 'error', size, message: `Variables du modèle : ${String(err)}` });
  }

  const motifs = new Map((pattern.motifs ?? []).map((m) => [m.id, m]));
  const parts: ExpandedPart[] = [];
  const endBy = new Map<string, number>();
  let previousEnd = 0;

  for (const part of pattern.parts) {
    const ctx: Ctx = {
      size,
      base,
      catalog,
      issues,
      held,
      rows: [],
      part,
      motifs,
      live: 0,
      nextSide: part.firstSide ?? 'rs',
      truncated: false,
    };

    let start: number;
    if (part.startStitches !== undefined) {
      start = count(ctx, part.startStitches, { ...base, live: previousEnd }, `Mailles de départ de « ${part.name} »`);
    } else if (part.startFrom !== undefined) {
      const from = endBy.get(part.startFrom);
      if (from === undefined) {
        addIssue(ctx, 'error', `« ${part.name} » reprend la partie inconnue « ${part.startFrom} ».`);
        start = 0;
      } else {
        start = from;
      }
    } else {
      start = previousEnd;
    }

    ctx.live = start;
    expandNodes(ctx, part.rows, {});

    parts.push({
      id: part.id,
      name: part.name,
      construction: part.construction,
      ...(part.note === undefined ? {} : { note: part.note }),
      startStitches: start,
      endStitches: ctx.live,
      rows: ctx.rows,
    });
    endBy.set(part.id, ctx.live);
    previousEnd = ctx.live;
  }

  for (const [pool, value] of held) {
    if (value < 0) {
      issues.push({
        severity: 'error',
        size,
        message: `Réserve « ${pool} » : ${-value} maille(s) reprise(s) de plus que mises en attente.`,
      });
    }
  }

  return {
    pattern,
    size,
    parts,
    catalog,
    issues,
    held: Object.fromEntries(held),
    rowCount: parts.reduce((n, p) => n + p.rows.length, 0),
  };
}

/** Retrouve la maille n° `index` (0-based) d'un rang. */
export function stitchAt(
  row: ExpandedRow,
  index: number,
): { section: ExpandedSection; run: ExpandedRun; indexInRun: number } | undefined {
  if (index < 0 || index >= row.stitchCount) return undefined;
  for (const section of row.sections) {
    if (index >= section.firstIndex + section.stitchCount) continue;
    for (const run of section.runs) {
      if (index < run.firstIndex + run.count) {
        return { section, run, indexInRun: index - run.firstIndex };
      }
    }
  }
  return undefined;
}

/**
 * Déroule un motif seul, rang par rang, vu de l'endroit : la base des
 * mini-diagrammes (A.1, A.2…) de l'écran et du PDF. Les comptes de mailles
 * ne sont pas vérifiés ici : c'est l'ouvrage qui les vérifie.
 */
export function expandMotif(pattern: Pattern, motifId: string, sizeId?: SizeId): ExpandedPart | undefined {
  const motif = pattern.motifs?.find((m) => m.id === motifId);
  if (!motif) return undefined;
  const size = sizeId ?? pattern.sizes[0]?.id ?? 'unique';
  let base: Record<string, number> = {};
  try {
    base = resolveVariables(pattern.variables, size);
  } catch {
    /* signalé par la validation du modèle */
  }
  const part: Part = { id: `motif:${motif.id}`, name: motif.name, construction: 'round', rows: [] };
  const ctx: Ctx = {
    size,
    base,
    catalog: stitchCatalog(pattern.stitches),
    issues: [],
    held: new Map(),
    rows: [],
    part,
    motifs: new Map((pattern.motifs ?? []).map((m) => [m.id, m])),
    live: 0,
    nextSide: 'rs',
    truncated: false,
  };
  motif.rows.forEach((spec, i) => {
    const number = i + 1;
    const { sections, stitchCount, consumes, produces } = expandSections(
      ctx,
      [{ name: motif.name, runs: [{ motif: motif.id, row: number }] }],
      { ...base, row: number },
      number,
      'rs',
    );
    ctx.rows.push({
      key: `${part.id}:${number}`,
      partId: part.id,
      partName: motif.name,
      construction: 'round',
      number,
      label: `Rang ${number}`,
      side: 'rs',
      ...(spec.note === undefined ? {} : { note: spec.note }),
      shortRow: false,
      sections,
      stitchCount,
      consumes,
      produces,
      liveBefore: consumes,
      liveAfter: produces,
    });
  });
  return {
    id: part.id,
    name: motif.name,
    construction: 'round',
    ...(motif.note === undefined ? {} : { note: motif.note }),
    startStitches: ctx.rows[0]?.consumes ?? 0,
    endStitches: ctx.rows[ctx.rows.length - 1]?.produces ?? 0,
    rows: ctx.rows,
  };
}
