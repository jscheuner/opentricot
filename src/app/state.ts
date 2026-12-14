/**
 * État de l'application : le modèle ouvert, sa version déroulée pour la taille
 * choisie, le projet (progression) et le pas du mode suivi.
 */

import {
  expandPattern,
  isNewer,
  newProject,
  validatePattern,
  type ExpandedPattern,
  type Position,
  type Project,
  type Step,
  type ValidationReport,
} from '../engine/index.js';
import { prefs, saveProject, type StoredPattern } from './store.js';

export interface AppState {
  stored?: StoredPattern;
  expanded?: ExpandedPattern;
  report?: ValidationReport;
  project?: Project;
  size: string;
  step: Step;
}

export const state: AppState = {
  size: prefs.get('size') ?? '',
  step: (prefs.get('step') as Step | null) ?? 'stitch',
};

type Listener = () => void;
const listeners = new Set<Listener>();

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emit(): void {
  for (const listener of listeners) listener();
}

function recompute(): void {
  if (!state.stored) {
    state.expanded = undefined;
    state.report = undefined;
    return;
  }
  const sizes = state.stored.pattern.sizes;
  if (!sizes.some((s) => s.id === state.size)) state.size = sizes[0]?.id ?? 'unique';
  state.expanded = expandPattern(state.stored.pattern, state.size);
  state.report = validatePattern(state.stored.pattern);
}

/** Ouvre un modèle, avec son projet de suivi s'il existe déjà. */
export function openPattern(stored: StoredPattern, project?: Project): void {
  state.stored = stored;
  if (project) state.size = project.size;
  recompute();
  state.project = project ?? (state.expanded ? newProject(state.expanded) : undefined);
  prefs.set('lastPattern', stored.id);
  // Un projet existant n'est pas réenregistré à l'ouverture : sa date ne doit
  // changer que si l'on tricote, sinon il l'emporterait à tort sur une
  // progression plus récente faite sur un autre appareil.
  if (!project && state.project) void saveProject(state.project);
  emit();
}

export function setSize(size: string): void {
  state.size = size;
  prefs.set('size', size);
  recompute();
  if (state.project && state.expanded) {
    state.project.size = size;
    // La position reste valable : les parties et les rangs ne changent pas de nom.
    state.project.position = clampPosition(state.project.position);
    void saveProject(state.project);
  }
  emit();
}

function clampPosition(position: Position): Position {
  const part = state.expanded?.parts.find((p) => p.id === position.partId);
  if (!part || part.rows.length === 0) {
    const first = state.expanded?.parts.find((p) => p.rows.length > 0);
    return { partId: first?.id ?? '', row: 1, stitch: 0 };
  }
  const row = part.rows[Math.min(position.row, part.rows.length) - 1] ?? part.rows[0]!;
  return { partId: part.id, row: row.number, stitch: Math.min(position.stitch, row.stitchCount - 1) };
}

export function setStep(step: Step): void {
  state.step = step;
  prefs.set('step', step);
  emit();
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let pending: Project | undefined;
let persistAsked = false;

/**
 * Enregistre le projet sans bloquer le tricot : une seule écriture, 400 ms
 * après la dernière action (une rafale de +1 ne fait qu'une écriture).
 */
export function touchProject(): void {
  if (!state.project) return;
  pending = state.project;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushProject, 400);
  void askPersistentStorage();
}

/** Écrit tout de suite ce qui attend encore le délai (fermeture de la page). */
export function flushProject(): void {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  const project = pending;
  pending = undefined;
  if (project) void saveProject(project);
}

/**
 * Au premier suivi, demande au navigateur de ne pas effacer les données du
 * site quand il manque de place (Safari, notamment, efface sinon un site
 * non visité depuis quelques semaines). Firefox peut afficher une
 * autorisation : elle vient donc d'un geste de l'utilisateur, jamais au
 * chargement. Un refus ne change rien au fonctionnement.
 */
async function askPersistentStorage(): Promise<void> {
  if (persistAsked) return;
  persistAsked = true;
  try {
    if (!navigator.storage?.persist || (await navigator.storage.persisted())) return;
    await navigator.storage.persist();
  } catch {
    /* navigateur sans cette API : le stockage reste « au mieux » */
  }
}

/**
 * Fermeture de l'onglet, passage à une autre appli, écran verrouillé :
 * on écrit sans attendre, pour ne jamais perdre le dernier +1.
 */
export function saveOnExit(): void {
  addEventListener('pagehide', flushProject);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushProject();
  });
}

export function setPosition(position: Position): void {
  if (!state.project) return;
  state.project.position = position;
  state.project.finished = false;
  touchProject();
  emit();
}

export function setPatternAndKeep(update: (pattern: AppState['stored']) => void): void {
  if (!state.stored) return;
  update(state.stored);
  recompute();
  emit();
}

/** Recalcule sans redessiner la vue (l'éditeur met lui-même à jour ce qui change). */
export function recomputeQuietly(): void {
  recompute();
}

export function recomputeNow(): void {
  recompute();
  emit();
}

/** Le projet ouvert suit-il bien le modèle ouvert ? */
export function projectMatches(project: Project | undefined): boolean {
  return !!project && !!state.stored && project.patternId === state.stored.pattern.id;
}

/**
 * Des modèles ou projets ont été reçus du compte : on met à jour ce qui est
 * ouvert, sauf si l'appareil a lui-même plus récent (un +1 pas encore écrit).
 */
export function applyRemote(patterns: StoredPattern[], projects: Project[]): void {
  const pattern = state.stored && patterns.find((p) => p.id === state.stored!.id);
  if (pattern) state.stored = pattern;
  const project = state.project && projects.find((p) => p.id === state.project!.id);
  if (project && !pending && isNewer(project.modified, state.project!.modified)) {
    state.project = project;
    if (project.size) state.size = project.size;
  }
  if (pattern || project) recompute();
  // Le modèle a pu changer sur l'autre appareil : la position doit rester dedans.
  if (state.project && state.expanded) state.project.position = clampPosition(state.project.position);
  emit();
}
