/**
 * Stockage local : tout fonctionne hors ligne, sans compte et sans serveur.
 * IndexedDB par défaut, repli sur localStorage si elle est indisponible
 * (navigation privée, navigateur restreint).
 */

import type { Pattern, PatternMeta, Project, SyncKind, Tombstone } from '../engine/index.js';

const DB_NAME = 'opentricot';
const DB_VERSION = 1;
const PATTERNS = 'patterns';
const PROJECTS = 'projects';

export interface StoredPattern {
  id: string;
  pattern: Pattern;
  meta: PatternMeta;
  images?: Record<string, Uint8Array>;
  updated: string;
}

let dbPromise: Promise<IDBDatabase | undefined> | undefined;

function openDb(): Promise<IDBDatabase | undefined> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(undefined);
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PATTERNS)) db.createObjectStore(PATTERNS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(PROJECTS)) {
        const store = db.createObjectStore(PROJECTS, { keyPath: 'id' });
        store.createIndex('patternId', 'patternId');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(undefined);
  });
  return dbPromise;
}

function fallbackKey(store: string): string {
  return `opentricot:${store}`;
}

function fallbackRead<T>(store: string): Record<string, T> {
  try {
    return JSON.parse(localStorage.getItem(fallbackKey(store)) ?? '{}') as Record<string, T>;
  } catch {
    return {};
  }
}

function fallbackWrite<T>(store: string, data: Record<string, T>): void {
  try {
    localStorage.setItem(fallbackKey(store), JSON.stringify(data));
  } catch {
    /* quota dépassé : on ne bloque pas le tricot en cours */
  }
}

async function put<T extends { id: string }>(store: string, value: T): Promise<void> {
  const db = await openDb();
  if (!db) {
    const data = fallbackRead<T>(store);
    data[value.id] = value;
    fallbackWrite(store, data);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getAll<T>(store: string): Promise<T[]> {
  const db = await openDb();
  if (!db) return Object.values(fallbackRead<T>(store));
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const request = tx.objectStore(store).getAll();
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error);
  });
}

async function getOne<T>(store: string, id: string): Promise<T | undefined> {
  const db = await openDb();
  if (!db) return fallbackRead<T>(store)[id];
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const request = tx.objectStore(store).get(id);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}

async function remove(store: string, id: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    const data = fallbackRead<unknown>(store);
    delete data[id];
    fallbackWrite(store, data);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Écoute des changements locaux (la synchronisation s'y abonne). Les écritures
 * qui viennent du compte passent par les fonctions `*FromSync` et ne
 * déclenchent rien : sinon chaque réception repartirait aussitôt.
 */
type ChangeListener = (kind: SyncKind) => void;
const changeListeners = new Set<ChangeListener>();

export function onLocalChange(listener: ChangeListener): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

function changed(kind: SyncKind): void {
  for (const listener of changeListeners) listener(kind);
}

// Traces des suppressions, pour les propager aux autres appareils une fois
// connecté. Quelques octets par suppression ; effacées après envoi.
const TOMBSTONES = 'opentricot:tombstones';

export function listTombstones(): Tombstone[] {
  try {
    return JSON.parse(localStorage.getItem(TOMBSTONES) ?? '[]') as Tombstone[];
  } catch {
    return [];
  }
}

function writeTombstones(list: Tombstone[]): void {
  try {
    localStorage.setItem(TOMBSTONES, JSON.stringify(list));
  } catch {
    /* ignoré : au pire, la suppression ne sera pas propagée */
  }
}

function addTombstone(kind: SyncKind, id: string): void {
  const list = listTombstones().filter((t) => !(t.kind === kind && t.id === id));
  list.push({ kind, id, modified: new Date().toISOString() });
  writeTombstones(list);
}

function dropTombstone(kind: SyncKind, id: string): void {
  const list = listTombstones();
  const kept = list.filter((t) => !(t.kind === kind && t.id === id));
  if (kept.length !== list.length) writeTombstones(kept);
}

/** Oublie les traces bien reçues par le compte (une suppression refaite depuis reste en attente). */
export function clearTombstones(sent: Tombstone[]): void {
  const done = new Set(sent.map((t) => `${t.kind}:${t.id}:${t.modified}`));
  writeTombstones(listTombstones().filter((t) => !done.has(`${t.kind}:${t.id}:${t.modified}`)));
}

export async function savePattern(entry: Omit<StoredPattern, 'updated'>): Promise<StoredPattern> {
  const stored: StoredPattern = { ...entry, updated: new Date().toISOString() };
  await put(PATTERNS, stored);
  dropTombstone('pattern', stored.id);
  changed('pattern');
  return stored;
}

export const listPatterns = (): Promise<StoredPattern[]> => getAll<StoredPattern>(PATTERNS);
export const getPattern = (id: string): Promise<StoredPattern | undefined> => getOne<StoredPattern>(PATTERNS, id);

export async function deletePattern(id: string): Promise<void> {
  await remove(PATTERNS, id);
  addTombstone('pattern', id);
  changed('pattern');
}

export async function saveProject(project: Project): Promise<void> {
  // La date est aussi mise à jour sur l'objet en mémoire : c'est elle qui
  // départage ce projet d'une version reçue d'un autre appareil.
  project.modified = new Date().toISOString();
  await put(PROJECTS, { ...project });
  dropTombstone('project', project.id);
  changed('project');
}

export const listProjects = (): Promise<Project[]> => getAll<Project>(PROJECTS);
export const getProject = (id: string): Promise<Project | undefined> => getOne<Project>(PROJECTS, id);

export async function deleteProject(id: string): Promise<void> {
  await remove(PROJECTS, id);
  addTombstone('project', id);
  changed('project');
}

/** Enregistre tel quel ce qui vient du compte (dates conservées, sans écho). */
export async function savePatternFromSync(stored: StoredPattern): Promise<void> {
  await put(PATTERNS, stored);
  dropTombstone('pattern', stored.id);
}

export async function saveProjectFromSync(project: Project): Promise<void> {
  await put(PROJECTS, project);
  dropTombstone('project', project.id);
}

export async function deleteFromSync(kind: SyncKind, id: string): Promise<void> {
  await remove(kind === 'pattern' ? PATTERNS : PROJECTS, id);
}

/** Préférences légères (dernier modèle ouvert, taille choisie, pas du suivi). */
export const prefs = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(`opentricot:pref:${key}`);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(`opentricot:pref:${key}`, value);
    } catch {
      /* ignoré */
    }
  },
  remove(key: string): void {
    try {
      localStorage.removeItem(`opentricot:pref:${key}`);
    } catch {
      /* ignoré */
    }
  },
};
