/**
 * Compte en ligne et synchronisation — **facultatifs**.
 *
 * Sans compte, rien de tout ceci ne s'exécute : l'application reste
 * entièrement locale. Une fois connecté, les modèles et les projets sont
 * envoyés au compte (module Odoo `tricot`) et reçus des autres appareils :
 * on commence sur la tablette, on continue sur le téléphone.
 *
 * - Authentification par la session du serveur (cookie HttpOnly) : aucun
 *   mot de passe ni clé n'est gardé dans le navigateur.
 * - Hors ligne, les changements attendent : ils partent au retour du réseau.
 * - Conflits : le plus récent gagne (voir `engine/sync.ts`).
 */

import {
  incoming,
  outgoing,
  readTricot,
  writeTricot,
  type Project,
  type SyncItem,
  type SyncKind,
  type Tombstone,
} from '../engine/index.js';
import { applyRemote } from './state.js';
import {
  clearTombstones,
  deleteFromSync,
  listPatterns,
  listProjects,
  listTombstones,
  onLocalChange,
  prefs,
  savePatternFromSync,
  saveProjectFromSync,
  type StoredPattern,
} from './store.js';

export interface Account {
  id: number;
  name: string;
  login: string;
}

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'offline' | 'error';

export interface SyncState {
  account?: Account;
  status: SyncStatus;
  /** Date de la dernière synchronisation réussie. */
  last?: string;
  error?: string;
}

const PREF_ACCOUNT = 'sync:account';
const PREF_CURSOR = 'sync:cursor';
const PREF_PUSHED = 'sync:pushed';
const PREF_LAST = 'sync:last';
const PREF_API = 'apiUrl';

/**
 * Délai après un changement local : une rafale de +1 ne fait qu'un envoi.
 * Court pour la progression (on veut la retrouver tout de suite sur l'autre
 * appareil), plus long pour l'éditeur de modèle (fichier plus lourd).
 */
const DEBOUNCE_MS: Record<SyncKind, number> = { project: 1500, pattern: 4000 };
/** Même en tricotant sans pause, la position part au moins toutes les 5 s. */
const MAX_WAIT_MS = 5000;
/**
 * Réception régulière tant que l'application est visible : toutes les 4 s
 * en mode suivi (on veut voir avancer l'autre appareil), 20 s ailleurs.
 */
const POLL_FOLLOW_MS = 4000;
const POLL_EVERY_TICKS = 5;

function readAccount(): Account | undefined {
  try {
    const raw = prefs.get(PREF_ACCOUNT);
    return raw ? (JSON.parse(raw) as Account) : undefined;
  } catch {
    return undefined;
  }
}

export const sync: SyncState = {
  ...(readAccount() ? { account: readAccount()!, status: 'idle' as const } : { status: 'off' as const }),
  ...(prefs.get(PREF_LAST) ? { last: prefs.get(PREF_LAST)! } : {}),
};

type Listener = () => void;
const listeners = new Set<Listener>();

export function onSyncChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function update(patch: Partial<SyncState>): void {
  Object.assign(sync, patch);
  if (!patch.error && patch.status && patch.status !== 'error') delete sync.error;
  for (const listener of listeners) listener();
}

// ---------------------------------------------------------------------------
// Adresse du serveur
// ---------------------------------------------------------------------------

/**
 * Le serveur du compte : `api.<domaine du site>` en ligne, Odoo local
 * (port 8069) en développement. Modifiable (Odoo auto-hébergé ailleurs).
 */
export function defaultApiUrl(): string {
  const { hostname, protocol } = location;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '') return `http://${hostname || 'localhost'}:8069`;
  // Développement sur le réseau local (http://192.168.x.y:8137, http://mon-pc:8137) :
  // Odoo tourne sur la même machine.
  const ip = /^[\d.]+$/.test(hostname) || hostname.includes(':');
  if (ip || !hostname.includes('.') || hostname.endsWith('.local')) return `${protocol}//${hostname}:8069`;
  return `${protocol}//api.${hostname.replace(/^www\./, '')}`;
}

export function apiUrl(): string {
  return (prefs.get(PREF_API) || defaultApiUrl()).replace(/\/+$/, '');
}

export function setApiUrl(url: string): void {
  if (url.trim() && url.trim() !== defaultApiUrl()) prefs.set(PREF_API, url.trim());
  else prefs.remove(PREF_API);
}

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl()}/api/tricot/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'include',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError('Serveur injoignable (hors ligne ?).', 0);
  }
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    /* réponse vide ou non JSON */
  }
  if (!response.ok) {
    const message = (data as { error?: string } | null)?.error ?? `Erreur du serveur (${response.status}).`;
    throw new ApiError(message, response.status);
  }
  return data as T;
}

// ---------------------------------------------------------------------------
// Compte
// ---------------------------------------------------------------------------

function signedIn(account: Account): void {
  prefs.set(PREF_ACCOUNT, JSON.stringify(account));
  // Nouveau compte (ou reconnexion) : tout envoyer et tout recevoir.
  prefs.remove(PREF_CURSOR);
  prefs.remove(PREF_PUSHED);
  update({ account, status: 'idle' });
  void syncNow();
}

function signedOut(): void {
  for (const key of [PREF_ACCOUNT, PREF_CURSOR, PREF_PUSHED, PREF_LAST]) prefs.remove(key);
  delete sync.account;
  delete sync.last;
  update({ status: 'off' });
}

export async function login(email: string, password: string): Promise<void> {
  const { user } = await call<{ user: Account }>('login', { login: email, password });
  signedIn(user);
}

export async function signup(name: string, email: string, password: string): Promise<void> {
  const { user } = await call<{ user: Account }>('signup', { name, login: email, password });
  signedIn(user);
}

/** Se déconnecter : les données restent sur l'appareil. */
export async function logout(): Promise<void> {
  try {
    await call('logout', {});
  } catch {
    /* hors ligne : la session expirera d'elle-même */
  }
  signedOut();
}

/** La session est-elle toujours ouverte côté serveur ? */
async function checkSession(): Promise<boolean> {
  try {
    const { user } = await call<{ user: Account | null }>('session');
    if (!user) {
      signedOut();
      update({ status: 'error', error: 'Session expirée : reconnectez-vous pour reprendre la synchronisation.' });
      return false;
    }
    if (user.login !== sync.account?.login) prefs.set(PREF_ACCOUNT, JSON.stringify(user));
    update({ account: user });
    return true;
  } catch (error) {
    update({ status: (error as ApiError).status === 0 ? 'offline' : 'error', error: (error as Error).message });
    return false;
  }
}

// ---------------------------------------------------------------------------
// Synchronisation
// ---------------------------------------------------------------------------

interface SyncResponse {
  cursor: string;
  patterns: { id: string; modified: string; deleted?: boolean; file?: string }[];
  projects: SyncItem<Project>[];
  rejected: { kind: string; id: string; error: string }[];
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

let running: Promise<void> | undefined;
let again = false;

/** Synchronise maintenant (une seule à la fois ; une demande pendant l'envoi relance après). */
export function syncNow(): Promise<void> {
  if (!sync.account) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await runOnce();
      } while (again);
    } finally {
      running = undefined;
    }
  })();
  return running;
}

async function runOnce(): Promise<void> {
  if (!sync.account) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    update({ status: 'offline' });
    return;
  }
  update({ status: 'syncing' });

  // Ce qui change pendant l'envoi repartira la fois suivante.
  const startedAt = new Date().toISOString();
  const pushedSince = prefs.get(PREF_PUSHED) ?? undefined;
  const [patterns, projects] = await Promise.all([listPatterns(), listProjects()]);
  const tombstones = listTombstones();
  const deadPatterns = tombstones.filter((t) => t.kind === 'pattern');
  const deadProjects = tombstones.filter((t) => t.kind === 'project');

  const patternById = new Map(patterns.map((p) => [p.id, p]));
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const outPatterns = await Promise.all(
    outgoing(patterns.map((p) => ({ id: p.id, modified: p.updated })), deadPatterns, pushedSince).map(async (item) => {
      if (item.deleted) return item;
      const stored = patternById.get(item.id)!;
      const bytes = await writeTricot({
        pattern: stored.pattern,
        meta: stored.meta,
        ...(stored.images ? { images: stored.images } : {}),
      });
      return { ...item, file: toBase64(bytes) };
    }),
  );
  const outProjects = outgoing(projects, deadProjects, pushedSince).map((item) =>
    item.deleted ? item : { ...item, data: projectById.get(item.id)! },
  );

  let response: SyncResponse;
  try {
    response = await call<SyncResponse>('sync', {
      since: prefs.get(PREF_CURSOR) ?? null,
      patterns: outPatterns,
      projects: outProjects,
    });
  } catch (error) {
    const status = (error as ApiError).status;
    if (status === 401) {
      signedOut();
      update({ status: 'error', error: 'Session expirée : reconnectez-vous pour reprendre la synchronisation.' });
    } else {
      update({ status: status === 0 ? 'offline' : 'error', error: (error as Error).message });
    }
    return;
  }

  clearTombstones(tombstones as Tombstone[]);
  prefs.set(PREF_PUSHED, startedAt);
  prefs.set(PREF_CURSOR, response.cursor);

  const received = await applyIncoming(response);
  const last = new Date().toISOString();
  prefs.set(PREF_LAST, last);
  const rejected = response.rejected.length;
  update(
    rejected
      ? { status: 'error', last, error: `${rejected} élément(s) refusé(s) par le serveur : ${response.rejected[0]!.error}` }
      : { status: 'idle', last },
  );
  if (received) applyRemote(received.patterns, received.projects);
}

/** Enregistre ce qui vient du compte ; renvoie ce qui a changé (ou rien). */
async function applyIncoming(
  response: SyncResponse,
): Promise<{ patterns: StoredPattern[]; projects: Project[] } | undefined> {
  const [patterns, projects] = await Promise.all([listPatterns(), listProjects()]);
  const tombstones = listTombstones();
  const stamps = (records: { id: string; modified: string }[], kind: Tombstone['kind']) => {
    const map = new Map(records.map((r) => [r.id, r.modified]));
    const dead = new Set<string>();
    for (const t of tombstones.filter((t) => t.kind === kind)) {
      map.set(t.id, t.modified);
      dead.add(t.id);
    }
    return [map, dead] as const;
  };

  const [patternStamps, deadPatterns] = stamps(patterns.map((p) => ({ id: p.id, modified: p.updated })), 'pattern');
  const patternPlan = incoming(
    patternStamps,
    deadPatterns,
    response.patterns.map((p) => ({ id: p.id, modified: p.modified, ...(p.deleted ? { deleted: true } : {}), ...(p.file ? { data: p.file } : {}) })),
  );
  const [projectStamps, deadProjects] = stamps(projects, 'project');
  const projectPlan = incoming(projectStamps, deadProjects, response.projects);

  const savedPatterns: StoredPattern[] = [];
  for (const item of patternPlan.save) {
    try {
      const read = await readTricot(fromBase64(item.data!));
      const stored: StoredPattern = {
        id: read.pattern.id,
        pattern: read.pattern,
        meta: { title: read.pattern.title, ...read.meta },
        ...(read.images ? { images: read.images } : {}),
        updated: item.modified,
      };
      await savePatternFromSync(stored);
      savedPatterns.push(stored);
    } catch {
      /* fichier illisible sur ce navigateur : on garde la version locale */
    }
  }
  const savedProjects: Project[] = [];
  for (const item of projectPlan.save) {
    const project: Project = { ...item.data!, modified: item.modified };
    await saveProjectFromSync(project);
    savedProjects.push(project);
  }
  for (const id of patternPlan.remove) await deleteFromSync('pattern', id);
  for (const id of projectPlan.remove) await deleteFromSync('project', id);

  const changed = savedPatterns.length + savedProjects.length + patternPlan.remove.length + projectPlan.remove.length;
  return changed ? { patterns: savedPatterns, projects: savedProjects } : undefined;
}

// ---------------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------------

let timer: ReturnType<typeof setTimeout> | undefined;
let waitingSince: number | undefined;

function scheduleSync(delay = DEBOUNCE_MS.pattern): void {
  if (!sync.account) return;
  const now = Date.now();
  waitingSince ??= now;
  // Chaque nouveau changement repousse l'envoi, mais jamais au-delà de MAX_WAIT_MS.
  const wait = Math.max(0, Math.min(delay, waitingSince + MAX_WAIT_MS - now));
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = undefined;
    waitingSince = undefined;
    void syncNow();
  }, wait);
}

/** Branche la synchronisation (sans effet tant qu'on n'est pas connecté). */
export function startSync(): void {
  onLocalChange((kind) => scheduleSync(DEBOUNCE_MS[kind]));
  addEventListener('online', () => scheduleSync(500));
  addEventListener('offline', () => sync.account && update({ status: 'offline' }));
  document.addEventListener('visibilitychange', () => {
    if (!sync.account) return;
    // En quittant l'application, on envoie tout de suite le dernier +1 ;
    // en y revenant, on récupère ce qui a été fait ailleurs.
    if (document.visibilityState === 'hidden') {
      clearTimeout(timer);
      timer = undefined;
      waitingSince = undefined;
      void syncNow();
    } else scheduleSync(300);
  });
  let tick = 0;
  setInterval(() => {
    tick++;
    if (!sync.account || document.visibilityState !== 'visible' || running) return;
    if (location.hash.startsWith('#/suivi') || tick % POLL_EVERY_TICKS === 0) void syncNow();
  }, POLL_FOLLOW_MS);
  if (sync.account) void checkSession().then((ok) => (ok ? syncNow() : undefined));
}

// ---------------------------------------------------------------------------
// Bibliothèque en ligne (facultative) : modèles publics, et ceux du compte
// ---------------------------------------------------------------------------

export type LibraryState = 'none' | 'pending' | 'approved' | 'refused';

export interface LibraryItem {
  /** Identifiant du modèle sur le serveur. */
  id: number;
  /** Champ `id` de pattern.json. */
  uid: string;
  title: string;
  author: string;
  license: string;
  sizes: string;
  tags: string[];
  modified: string;
  /** Pour ses propres modèles : copie d'un modèle de quelqu'un d'autre (titre — auteur). */
  copyOf?: string;
  /** Pour ses propres modèles : où en est la publication. */
  state?: LibraryState;
  stateLabel?: string;
}

export interface Library {
  user: Account | null;
  mine: LibraryItem[];
  public: LibraryItem[];
}

export async function fetchLibrary(options: { sync?: boolean } = {}): Promise<Library> {
  // Ses derniers modèles doivent être sur le serveur pour apparaître dans « Mes modèles ».
  if (sync.account && options.sync !== false) await syncNow().catch(() => undefined);
  return call<Library>('bibliotheque');
}

export async function fetchLibraryFile(id: number): Promise<Uint8Array> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl()}/api/tricot/bibliotheque/${id}/fichier`, { credentials: 'include' });
  } catch {
    throw new ApiError('Serveur injoignable (hors ligne ?).', 0);
  }
  if (!response.ok) throw new ApiError(response.status === 404 ? 'Modèle introuvable.' : `Erreur du serveur (${response.status}).`, response.status);
  return new Uint8Array(await response.arrayBuffer());
}

export function publishPattern(id: number, publish: boolean): Promise<LibraryItem> {
  return call<LibraryItem>(`bibliotheque/${id}/publier`, { publish });
}
