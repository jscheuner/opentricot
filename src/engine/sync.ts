/**
 * Règles de synchronisation entre appareils (sans réseau ni stockage ici :
 * fonctions pures, partagées par l'application et testées seules).
 *
 * Chaque enregistrement porte la date `modified` de sa dernière modification,
 * au format de `Date.prototype.toISOString()`. **Le plus récent gagne.** Une
 * suppression est une « trace » datée (`deleted: true`) qui voyage comme une
 * modification. Le serveur (module Odoo `tricot`) applique la même règle.
 */

export type SyncKind = 'pattern' | 'project';

export interface SyncItem<T = unknown> {
  id: string;
  modified: string;
  deleted?: boolean;
  /** Projet JSON, ou fichier `.tricot` en base64 pour un modèle. */
  data?: T;
}

export interface Tombstone {
  kind: SyncKind;
  id: string;
  /** Date de la suppression. */
  modified: string;
}

/** `a` est-il strictement plus récent que `b` ? Une date absente est la plus ancienne. */
/**
 * L'auteur a-t-il publié une version plus récente que la copie ?
 * `published` : date de la version actuellement dans la bibliothèque.
 */
export function hasNewerVersion(meta: { copiedFrom?: { modified: string } } | undefined, published: string | undefined): boolean {
  const copied = meta?.copiedFrom?.modified;
  return !!copied && isNewer(published, copied);
}

export function isNewer(a: string | undefined, b: string | undefined): boolean {
  if (!a) return false;
  if (!b) return true;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta) || Number.isNaN(tb)) return a > b;
  return ta > tb;
}

/**
 * Ce qu'un appareil doit envoyer : ce qui a changé depuis son dernier envoi
 * réussi (`since`, absent = tout), suppressions comprises.
 */
export function outgoing(
  records: { id: string; modified: string }[],
  tombstones: { id: string; modified: string }[],
  since?: string,
): { id: string; modified: string; deleted?: true }[] {
  const changed = (modified: string): boolean => !since || isNewer(modified, since);
  const deletedIds = new Set(tombstones.map((t) => t.id));
  return [
    ...records.filter((r) => !deletedIds.has(r.id) && changed(r.modified)).map((r) => ({ id: r.id, modified: r.modified })),
    ...tombstones.filter((t) => changed(t.modified)).map((t) => ({ id: t.id, modified: t.modified, deleted: true as const })),
  ];
}

export interface IncomingPlan<T> {
  /** À enregistrer sur l'appareil (nouveaux ou plus récents). */
  save: SyncItem<T>[];
  /** Identifiants à supprimer de l'appareil. */
  remove: string[];
}

/**
 * Ce qu'il faut faire de ce que renvoie le compte. `local` donne, pour chaque
 * identifiant connu de l'appareil (enregistrement ou trace de suppression), sa
 * date ; `localDeleted` dit lesquels sont des traces.
 */
export function incoming<T>(
  local: ReadonlyMap<string, string>,
  localDeleted: ReadonlySet<string>,
  items: SyncItem<T>[],
): IncomingPlan<T> {
  const plan: IncomingPlan<T> = { save: [], remove: [] };
  for (const item of items) {
    const mine = local.get(item.id);
    if (mine !== undefined && !isNewer(item.modified, mine)) continue; // l'appareil a plus récent
    if (item.deleted) {
      if (mine !== undefined && !localDeleted.has(item.id)) plan.remove.push(item.id);
    } else if (item.data !== undefined) {
      plan.save.push(item);
    }
  }
  return plan;
}
