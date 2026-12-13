/**
 * Validation d'un modèle.
 *
 * Deux niveaux :
 *  1. structure (champs obligatoires, identifiants uniques, mailles connues) ;
 *  2. comptes de mailles, vérifiés rang par rang **pour chaque taille**.
 *
 * Le point 2 est non négociable : un modèle dont les comptes ne tombent pas
 * juste n'est pas publiable (et c'est l'erreur classique d'une IA).
 */

import type { Pattern, RowNode, SizeId } from './types.js';
import { isRowLoop } from './types.js';
import { expandPattern, type Issue } from './expand.js';
import { stitchCatalog } from './stitches.js';

export interface ValidationReport {
  ok: boolean;
  issues: Issue[];
  errors: Issue[];
  warnings: Issue[];
  /** Mailles vivantes à la fin de chaque partie, par taille. */
  stitchCounts: Record<SizeId, Record<string, number>>;
}

function walkRows(nodes: RowNode[], visit: (node: RowNode) => void): void {
  for (const node of nodes) {
    visit(node);
    if (isRowLoop(node)) walkRows(node.rows, visit);
  }
}

function checkStructure(pattern: Pattern, issues: Issue[]): void {
  const err = (message: string, partId?: string): void => {
    issues.push({ severity: 'error', message, ...(partId === undefined ? {} : { partId }) });
  };
  const warn = (message: string, partId?: string): void => {
    issues.push({ severity: 'warning', message, ...(partId === undefined ? {} : { partId }) });
  };

  if (pattern.format !== 'tricot') err('Le champ « format » doit valoir « tricot ».');
  if (!pattern.schemaVersion) err('Le champ « schemaVersion » est obligatoire.');
  if (!pattern.title?.trim()) warn('Le modèle n’a pas de titre.');

  if (!Array.isArray(pattern.sizes) || pattern.sizes.length === 0) {
    err('Le modèle doit déclarer au moins une taille.');
  } else {
    const seen = new Set<string>();
    for (const size of pattern.sizes) {
      if (!size.id) err('Une taille n’a pas d’identifiant.');
      else if (seen.has(size.id)) err(`Taille en double : « ${size.id} ».`);
      else seen.add(size.id);
    }
  }

  if (!Array.isArray(pattern.parts) || pattern.parts.length === 0) {
    err('Le modèle doit contenir au moins une partie.');
    return;
  }

  const catalog = stitchCatalog(pattern.stitches);
  const partIds = new Set<string>();
  for (const part of pattern.parts) {
    if (!part.id) err(`La partie « ${part.name ?? '?'} » n’a pas d’identifiant.`);
    else if (partIds.has(part.id)) err(`Partie en double : « ${part.id} ».`);
    else partIds.add(part.id);

    if (part.construction !== 'flat' && part.construction !== 'round') {
      err(`« ${part.name} » : « construction » doit valoir « flat » ou « round ».`, part.id);
    }
    if (!Array.isArray(part.rows) || part.rows.length === 0) {
      warn(`« ${part.name} » ne contient aucun rang.`, part.id);
    }

    walkRows(part.rows ?? [], (node) => {
      if (isRowLoop(node)) {
        if (node.rows.length === 0) warn(`« ${part.name} » : répétition vide.`, part.id);
        return;
      }
      if (!Array.isArray(node.sections) || node.sections.length === 0) {
        warn(`« ${part.name} » : rang sans section.`, part.id);
        return;
      }
      for (const section of node.sections) {
        if (!Array.isArray(section.runs) || section.runs.length === 0) {
          warn(`« ${part.name} » : section « ${section.name ?? '?'} » sans mailles.`, part.id);
          continue;
        }
        for (const run of section.runs) {
          if (!catalog.has(run.stitch)) {
            err(`« ${part.name} » : type de maille inconnu « ${run.stitch} ».`, part.id);
          }
        }
      }
    });
  }

  for (const part of pattern.parts) {
    if (part.startFrom && !partIds.has(part.startFrom)) {
      err(`« ${part.name} » reprend la partie inconnue « ${part.startFrom} ».`, part.id);
    }
  }
}

/** Valide la structure puis les comptes de mailles, pour toutes les tailles. */
export function validatePattern(pattern: Pattern): ValidationReport {
  const issues: Issue[] = [];
  checkStructure(pattern, issues);

  const stitchCounts: Record<SizeId, Record<string, number>> = {};
  const sizes = pattern.sizes?.length ? pattern.sizes : [{ id: 'unique', label: 'Taille unique' }];
  for (const size of sizes) {
    const expanded = expandPattern(pattern, size.id);
    issues.push(...expanded.issues);
    stitchCounts[size.id] = Object.fromEntries(
      expanded.parts.map((p) => [p.id, p.endStitches]),
    );
  }

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  return { ok: errors.length === 0, issues, errors, warnings, stitchCounts };
}

/** Résumé lisible d'un rapport de validation. */
export function formatReport(report: ValidationReport): string {
  if (report.issues.length === 0) return 'Modèle valide : tous les comptes de mailles tombent juste.';
  const lines = report.issues.map((issue) => {
    const where = [issue.size && `taille ${issue.size}`, issue.partId, issue.rowNumber && `rang ${issue.rowNumber}`]
      .filter(Boolean)
      .join(' · ');
    const prefix = issue.severity === 'error' ? 'Erreur' : 'Avertissement';
    return where ? `${prefix} [${where}] ${issue.message}` : `${prefix} ${issue.message}`;
  });
  return lines.join('\n');
}
