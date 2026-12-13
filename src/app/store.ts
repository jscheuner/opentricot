/**
 * Stockage local : tout fonctionne hors ligne, sans compte et sans serveur.
 * IndexedDB par défaut, repli sur localStorage si elle est indisponible
 * (navigation privée, navigateur restreint).
 */

import type { Pattern, PatternMeta, Project } from '../engine/index.js';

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

export async function savePattern(entry: Omit<StoredPattern, 'updated'>): Promise<StoredPattern> {
  const stored: StoredPattern = { ...entry, updated: new Date().toISOString() };
  await put(PATTERNS, stored);
  return stored;
}

export const listPatterns = (): Promise<StoredPattern[]> => getAll<StoredPattern>(PATTERNS);
export const getPattern = (id: string): Promise<StoredPattern | undefined> => getOne<StoredPattern>(PATTERNS, id);
export const deletePattern = (id: string): Promise<void> => remove(PATTERNS, id);

export const saveProject = (project: Project): Promise<void> =>
  put(PROJECTS, { ...project, modified: new Date().toISOString() });
export const listProjects = (): Promise<Project[]> => getAll<Project>(PROJECTS);
export const getProject = (id: string): Promise<Project | undefined> => getOne<Project>(PROJECTS, id);
export const deleteProject = (id: string): Promise<void> => remove(PROJECTS, id);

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
};
