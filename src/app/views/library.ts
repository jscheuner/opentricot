/**
 * Bibliothèque en ligne — **facultative**.
 *
 * Sans compte : les modèles publics (approuvés par la modération).
 * Connecté : en plus, ses propres modèles en ligne, que l'on peut proposer à
 * la bibliothèque ou en retirer. Ouvrir un modèle l'enregistre sur l'appareil :
 * il reste ensuite utilisable hors ligne, comme tout fichier .tricot.
 *
 * Une copie garde son origine (`copiedFrom` dans meta.json) : la bibliothèque
 * signale les nouvelles versions de l'auteur, et une copie ne se propose pas
 * à la bibliothèque (le serveur le refuse aussi).
 */

import { hasNewerVersion, readTricotOrJson, type TricotFile } from '../../engine/index.js';
import { h, toast } from '../dom.js';
import { openPattern, state } from '../state.js';
import { getPattern, listPatterns, listProjects, savePattern, type StoredPattern } from '../store.js';
import {
  apiUrl,
  fetchLibrary,
  fetchLibraryFile,
  publishPattern,
  sync,
  type Library,
  type LibraryItem,
} from '../sync.js';
import { importBytes } from './home.js';

let filter = '';

/** Marque la copie : d'où elle vient, quelle version. */
function stamp(item: LibraryItem): (read: TricotFile) => void {
  return (read) => {
    read.meta = {
      ...read.meta,
      copiedFrom: {
        ...(item.title ? { title: item.title } : {}),
        ...(item.author ? { author: item.author } : {}),
        modified: item.modified,
        library: apiUrl(),
      },
    };
  };
}

/** Modèles publics plus récents que la copie gardée sur l'appareil, par identifiant. */
function newerVersions(publicItems: LibraryItem[], local: StoredPattern[]): Map<string, LibraryItem> {
  const byUid = new Map(local.map((p) => [p.id, p]));
  const out = new Map<string, LibraryItem>();
  for (const item of publicItems) {
    const copy = byUid.get(item.uid);
    if (copy && hasNewerVersion(copy.meta, item.modified)) out.set(item.uid, item);
  }
  return out;
}

/** Pour l'accueil : combien de copies ont une nouvelle version. */
export async function countUpdates(local: StoredPattern[]): Promise<number> {
  const library = await fetchLibrary({ sync: false });
  return newerVersions(library.public, local).size;
}

/** Remplace la copie par la nouvelle version ; la progression est gardée. */
async function updateCopy(item: LibraryItem): Promise<void> {
  const current = await getPattern(item.uid);
  if (!current) return;
  const read = await readTricotOrJson(await fetchLibraryFile(item.id));
  stamp(item)(read);
  const stored = await savePattern({
    id: current.id,
    pattern: read.pattern,
    meta: { title: read.pattern.title, ...read.meta },
    ...(read.images ? { images: read.images } : {}),
  });
  // Modèle ouvert en ce moment : on le recharge avec la même progression.
  if (state.stored?.id === stored.id) openPattern(stored, state.project);
}

async function open(item: LibraryItem): Promise<void> {
  // Déjà sur l'appareil (le sien, ou ouvert auparavant) : on reprend cette copie.
  const local = await getPattern(item.uid);
  if (local) {
    const project = (await listProjects())
      .filter((p) => p.patternId === item.uid)
      .sort((a, b) => b.modified.localeCompare(a.modified))[0];
    openPattern(local, project);
    location.hash = '#/suivi';
    return;
  }
  try {
    await importBytes(await fetchLibraryFile(item.id), item.title, stamp(item));
  } catch (error) {
    toast((error as Error).message, 'error');
  }
}

function matches(item: LibraryItem): boolean {
  const q = filter.trim().toLowerCase();
  if (!q) return true;
  return [item.title, item.author, item.sizes, ...item.tags].join(' ').toLowerCase().includes(q);
}

function card(item: LibraryItem, rerender: () => void, mine: boolean, newer?: LibraryItem): HTMLElement {
  const status = item.state ?? 'none';
  const listed = status === 'pending' || status === 'approved';
  const copy = mine && !!item.copyOf;
  return h(
    'article',
    { class: 'card' },
    h('h3', { text: item.title }),
    h('p', { class: 'card-meta', text: [item.sizes, item.author, item.license].filter(Boolean).join(' — ') }),
    item.tags.length ? h('p', { class: 'card-tags', text: item.tags.map((t) => `#${t}`).join(' ') }) : null,
    copy
      ? h('p', { class: 'card-origin', text: `Copie de « ${item.copyOf} »` })
      : mine
        ? h('p', {
            class: `badge lib-state lib-state--${status}`,
            text: item.stateLabel ?? 'Privé',
          })
        : null,
    newer
      ? h('p', { class: 'badge lib-state lib-state--pending', text: 'Nouvelle version de l’auteur' })
      : null,
    h(
      'div',
      { class: 'card-actions' },
      h('button', { class: 'btn btn--primary', text: 'Ouvrir', on: { click: () => void open(item) } }),
      newer
        ? h('button', {
            class: 'btn',
            text: 'Mettre à jour',
            on: {
              click: () => {
                const ok = confirm(
                  `Remplacer votre copie de « ${newer.title} » par la nouvelle version de l’auteur ?\n\n` +
                    'Votre progression est conservée. Si vous aviez modifié votre copie, ces changements sont remplacés.',
                );
                if (!ok) return;
                void updateCopy(newer)
                  .then(() => {
                    toast('Modèle mis à jour. Vérifiez votre position si le modèle a beaucoup changé.');
                    rerender();
                  })
                  .catch((error: Error) => toast(error.message, 'error'));
              },
            },
          })
        : null,
      mine && !copy
        ? h('button', {
            class: 'btn',
            text: listed ? 'Retirer de la bibliothèque' : 'Proposer à la bibliothèque',
            on: {
              click: () => {
                const question = listed
                  ? `Retirer « ${item.title} » de la bibliothèque publique ? Il reste dans votre compte.`
                  : `Proposer « ${item.title} » à la bibliothèque publique ?\n\n` +
                    `Après validation par la modération, tout le monde pourra le voir et le télécharger, ` +
                    `sous la licence ${item.license}. Le nom de votre compte n'est pas affiché, seulement ` +
                    `l'auteur indiqué dans le modèle${item.author ? ` (${item.author})` : ''}.`;
                if (!confirm(question)) return;
                void publishPattern(item.id, !listed)
                  .then((updated) => {
                    Object.assign(item, updated);
                    toast(listed ? 'Modèle retiré de la bibliothèque.' : 'Modèle proposé : il apparaîtra après la modération.');
                    rerender();
                  })
                  .catch((error: Error) => toast(error.message, 'error'));
              },
            },
          })
        : null,
    ),
  );
}

function section(
  title: string,
  items: LibraryItem[],
  empty: string,
  rerender: () => void,
  mine: boolean,
  updates: Map<string, LibraryItem>,
): HTMLElement {
  const shown = items.filter(matches);
  return h(
    'section',
    { class: 'block' },
    h('h2', { text: `${title} (${shown.length})` }),
    h(
      'div',
      { class: 'cards' },
      shown.length
        ? shown.map((item) => card(item, rerender, mine, item.copyOf || !mine ? updates.get(item.uid) : undefined))
        : [h('p', { class: 'muted', text: items.length ? 'Aucun modèle ne correspond à la recherche.' : empty })],
    ),
  );
}

export function render(container: HTMLElement): void {
  const results = h('div', { class: 'library-results' }, h('p', { class: 'muted', text: 'Chargement de la bibliothèque…' }));
  let library: Library | undefined;
  let updates = new Map<string, LibraryItem>();

  const paint = (): void => {
    if (!library) return;
    void listPatterns().then((local) => {
      updates = newerVersions(library!.public, local);
      draw();
    });
  };

  const draw = (): void => {
    if (!library) return;
    const signedIn = !!library.user;
    // Ses propres modèles publiés figurent déjà dans « Mes modèles en ligne ».
    const mineIds = new Set(library.mine.map((m) => m.id));
    results.replaceChildren(
      signedIn
        ? section(
            'Mes modèles en ligne',
            library.mine,
            'Aucun modèle dans votre compte. Les modèles de cet appareil y sont envoyés automatiquement.',
            paint,
            true,
            updates,
          )
        : h('p', {
            class: 'muted',
            text: sync.account
              ? 'Votre session a expiré : reconnectez-vous depuis l’accueil pour voir vos modèles.'
              : 'Connectez-vous depuis l’accueil pour retrouver vos modèles en ligne et partager les vôtres.',
          }),
      section(
        'Modèles publics',
        library.public.filter((p) => !mineIds.has(p.id)),
        'Aucun modèle public pour l’instant.',
        paint,
        false,
        updates,
      ),
    );
  };

  container.replaceChildren(
    h(
      'section',
      { class: 'hero hero--small' },
      h('h1', { text: 'Bibliothèque' }),
      h('p', {
        text: sync.account
          ? 'Vos modèles en ligne et les modèles publics, gratuits, vérifiés par la modération.'
          : 'Les modèles publics, gratuits, vérifiés par la modération.',
      }),
      h('input', {
        class: 'input library-search',
        attrs: { type: 'search', placeholder: 'Rechercher un titre, un auteur, une taille…', value: filter, 'aria-label': 'Rechercher' },
        on: {
          input: (event) => {
            filter = (event.target as HTMLInputElement).value;
            draw();
          },
        },
      }),
    ),
    results,
  );

  fetchLibrary()
    .then((data) => {
      library = data;
      paint();
    })
    .catch((error: Error) => {
      results.replaceChildren(
        h('p', { class: 'muted', text: `Bibliothèque en ligne inaccessible : ${error.message}` }),
        h('p', { class: 'muted', text: 'Vos modèles enregistrés sur cet appareil restent disponibles depuis l’accueil, même hors ligne.' }),
      );
    });
}
