/**
 * Accueil : bibliothèque locale, ouverture d'un fichier `.tricot`,
 * exemples et projets en cours. Aucun compte, aucun serveur.
 */

import {
  emptyPattern,
  expandPattern,
  newProject,
  readTricotOrJson,
  validatePattern,
  writeTricot,
  type Project,
  type TricotFile,
} from '../../engine/index.js';
import { download, h, pickFile, toast } from '../dom.js';
import { openPattern, state } from '../state.js';
import { sync } from '../sync.js';
import { accountBlock } from './account.js';
import { icon } from '../icons.js';
import { countUpdates } from './library.js';
import {
  deletePattern,
  deleteProject,
  getPattern,
  listPatterns,
  listProjects,
  savePattern,
  type StoredPattern,
} from '../store.js';

const EXAMPLES = [
  { file: 'exemples/echarpe-torsades.json', label: 'Écharpe aux torsades', hint: 'à plat, torsades, 8 rangs de motif' },
  { file: 'exemples/pull-raglan.json', label: 'Pull raglan de haut en bas', hint: 'en rond, 3 tailles, manches en attente' },
];

function go(route: string): void {
  location.hash = route;
}

export async function importBytes(
  bytes: Uint8Array,
  filename: string,
  adjust?: (read: TricotFile) => void,
): Promise<void> {
  const read = await readTricotOrJson(bytes);
  adjust?.(read);
  const report = validatePattern(read.pattern);
  const stored = await savePattern({
    id: read.pattern.id,
    pattern: read.pattern,
    meta: { title: read.pattern.title, ...read.meta },
    ...(read.images ? { images: read.images } : {}),
  });
  // Réimporter un modèle déjà connu ne doit pas effacer ni dupliquer le tricot en cours.
  const existing = (await listProjects())
    .filter((p) => p.patternId === read.pattern.id)
    .sort((a, b) => b.modified.localeCompare(a.modified))[0];
  openPattern(stored, existing);
  toast(
    report.ok
      ? `« ${read.pattern.title} » ouvert depuis ${filename}.`
      : `« ${read.pattern.title} » ouvert, mais ${report.errors.length} erreur(s) de comptes.`,
    report.ok ? 'info' : 'error',
  );
  go('#/suivi');
}

export async function openFromFile(): Promise<void> {
  const file = await pickFile('.tricot,.json,application/zip,application/json');
  if (!file) return;
  try {
    await importBytes(new Uint8Array(await file.arrayBuffer()), file.name);
  } catch (error) {
    toast(`Fichier illisible : ${(error as Error).message}`, 'error');
  }
}

async function loadExample(file: string): Promise<void> {
  const response = await fetch(file);
  if (!response.ok) {
    toast('Exemple introuvable.', 'error');
    return;
  }
  await importBytes(new Uint8Array(await response.arrayBuffer()), file);
}

export async function exportPattern(stored: StoredPattern): Promise<void> {
  const bytes = await writeTricot({
    pattern: stored.pattern,
    meta: stored.meta,
    ...(stored.images ? { images: stored.images } : {}),
  });
  const name = stored.pattern.title.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase();
  download(`${name}.tricot`, bytes as BlobPart, 'application/zip');
}

function patternCard(stored: StoredPattern, projects: Project[], refresh: () => void): HTMLElement {
  const report = validatePattern(stored.pattern);
  const project = projects.find((p) => p.patternId === stored.pattern.id);
  const sizes = stored.pattern.sizes.map((s) => s.label).join(' · ');

  return h(
    'article',
    { class: 'card' },
    h('h3', { text: stored.pattern.title }),
    h('p', {
      class: 'card-meta',
      text: [sizes, stored.meta.author, stored.meta.license].filter(Boolean).join(' — '),
    }),
    stored.meta.copiedFrom
      ? h('p', { class: 'card-origin', text: 'Copie d’un modèle de la bibliothèque' })
      : null,
    h('p', {
      class: report.ok ? 'badge badge--ok' : 'badge badge--error',
      text: report.ok
        ? 'Comptes de mailles vérifiés'
        : `${report.errors.length} erreur(s) de comptes`,
    }),
    h(
      'div',
      { class: 'card-actions' },
      h('button', {
        class: 'btn btn--primary',
        text: project ? 'Reprendre le suivi' : 'Tricoter',
        on: {
          click: () => {
            openPattern(stored, project);
            go('#/suivi');
          },
        },
      }),
      h('button', {
        class: 'btn',
        text: 'Explications',
        on: {
          click: () => {
            openPattern(stored, project);
            go('#/explications');
          },
        },
      }),
      h('button', {
        class: 'btn',
        text: 'Diagramme',
        on: {
          click: () => {
            openPattern(stored, project);
            go('#/diagramme');
          },
        },
      }),
      h('button', {
        class: 'btn',
        text: 'Éditer',
        on: {
          click: () => {
            openPattern(stored, project);
            go('#/editeur');
          },
        },
      }),
      h('button', { class: 'btn', text: 'Exporter .tricot', on: { click: () => void exportPattern(stored) } }),
      project
        ? h('button', {
            class: 'btn',
            text: 'Recommencer',
            title: 'Repartir du début sans toucher au modèle',
            on: {
              click: () => {
                if (!confirm('Recommencer ce tricot depuis le début ?')) return;
                void deleteProject(project.id).then(() => {
                  restart(stored);
                  go('#/suivi');
                });
              },
            },
          })
        : null,
      h('button', {
        class: 'btn btn--danger',
        text: 'Supprimer',
        on: {
          click: () => {
            const where = sync.account ? 'de cet appareil et de votre compte' : 'de cet appareil';
            if (!confirm(`Supprimer « ${stored.pattern.title} » ${where} ?`)) return;
            void (async () => {
              await deletePattern(stored.id);
              if (project) await deleteProject(project.id);
              refresh();
            })();
          },
        },
      }),
    ),
  );
}

function projectCard(project: Project, refresh: () => void): HTMLElement {
  return h(
    'article',
    { class: 'card card--project' },
    h('h3', { text: project.name ?? project.patternTitle }),
    h('p', {
      class: 'card-meta',
      text: `Taille ${project.size} · ${project.position.partId} · rang ${project.position.row}, maille ${project.position.stitch + 1}`,
    }),
    h(
      'div',
      { class: 'card-actions' },
      h('button', {
        class: 'btn btn--primary',
        text: 'Reprendre',
        on: {
          click: () => {
            void (async () => {
              const stored = await getPattern(project.patternId);
              if (!stored) {
                toast('Le modèle de ce projet n’est plus sur cet appareil.', 'error');
                return;
              }
              openPattern(stored, project);
              go('#/suivi');
            })();
          },
        },
      }),
      h('button', {
        class: 'btn btn--danger',
        text: 'Oublier',
        on: {
          click: () => {
            if (!confirm('Oublier cette progression ? Le modèle est conservé.')) return;
            void deleteProject(project.id).then(refresh);
          },
        },
      }),
    ),
  );
}

export function render(container: HTMLElement): void {
  const refresh = (): void => render(container);
  container.replaceChildren(
    h(
      'section',
      { class: 'hero' },
      h('h1', { text: 'OpenTricot' }),
      h('p', {
        text: 'Créez, suivez et partagez des modèles de tricot. Tout fonctionne hors ligne, sans compte.',
      }),
      h(
        'div',
        { class: 'hero-actions' },
        h('button', { class: 'btn btn--primary', text: 'Ouvrir un fichier .tricot', on: { click: () => void openFromFile() } }),
        h('button', {
          class: 'btn',
          text: 'Nouveau modèle',
          on: {
            click: () => {
              void (async () => {
                const pattern = emptyPattern();
                const stored = await savePattern({ id: pattern.id, pattern, meta: { title: pattern.title, language: 'fr' } });
                openPattern(stored);
                go('#/editeur');
              })();
            },
          },
        }),
      ),
    ),
    h(
      'a',
      { class: 'library-link', attrs: { href: '#/bibliotheque' } },
      icon('library'),
      h(
        'span',
        {},
        h('b', { text: 'Bibliothèque en ligne' }, h('span', { class: 'lib-updates', attrs: { id: 'lib-updates' } })),
        h('span', {
          text: sync.account
            ? 'Vos modèles en ligne et les modèles partagés par la communauté.'
            : 'Les modèles partagés par la communauté, gratuits.',
        }),
      ),
    ),
    // Connecté, on a sa propre bibliothèque : les exemples ne servent plus.
    ...(sync.account ? [] : [h('section', { class: 'block' }, h('h2', { text: 'Exemples' }), h(
      'div',
      { class: 'cards' },
      EXAMPLES.map((example) =>
        h(
          'article',
          { class: 'card' },
          h('h3', { text: example.label }),
          h('p', { class: 'card-meta', text: example.hint }),
          h('div', { class: 'card-actions' },
            h('button', { class: 'btn btn--primary', text: 'Charger', on: { click: () => void loadExample(example.file) } })),
        ),
      ),
    ))]),
    h('section', { class: 'block', attrs: { id: 'mes-modeles' } }, h('h2', { text: 'Mes modèles' }), h('div', { class: 'cards', attrs: { id: 'patterns' } }, h('p', { class: 'muted', text: 'Chargement…' }))),
    h('section', { class: 'block' }, h('h2', { text: 'Tricots en cours' }), h('div', { class: 'cards', attrs: { id: 'projects' } })),
    accountBlock(),
  );

  void (async () => {
    const [patterns, projects] = await Promise.all([listPatterns(), listProjects()]);
    void showUpdates(container, patterns);
    // L'utilisateur a pu changer d'écran pendant la lecture du stockage.
    const patternsNode = container.querySelector('#patterns');
    const projectsNode = container.querySelector('#projects');
    if (!patternsNode || !projectsNode) return;
    patternsNode.replaceChildren(
      ...(patterns.length
        ? patterns
            .sort((a, b) => b.updated.localeCompare(a.updated))
            .map((stored) => patternCard(stored, projects, refresh))
        : [
            h('p', {
              class: 'muted',
              text: sync.account
                ? 'Aucun modèle pour l’instant. Ouvrez un fichier .tricot ou choisissez-en un dans la bibliothèque.'
                : 'Aucun modèle pour l’instant. Chargez un exemple ou ouvrez un fichier .tricot.',
            }),
          ]),
    );
    const known = new Set(patterns.map((p) => p.pattern.id));
    projectsNode.replaceChildren(
      ...(projects.length
        ? projects
            .filter((p) => known.has(p.patternId))
            .sort((a, b) => b.modified.localeCompare(a.modified))
            .map((project) => projectCard(project, refresh))
        : [h('p', { class: 'muted', text: 'Aucun tricot en cours.' })]),
    );
  })();
}

/** Nouvelles versions des modèles copiés depuis la bibliothèque (s'il y en a). */
async function showUpdates(container: HTMLElement, patterns: StoredPattern[]): Promise<void> {
  if (!patterns.some((p) => p.meta.copiedFrom)) return; // rien à vérifier : aucun appel réseau
  const count = await countUpdates(patterns).catch(() => 0);
  const node = container.querySelector('#lib-updates');
  if (node && count) node.textContent = count > 1 ? `${count} nouvelles versions` : 'Nouvelle version';
}

/** Repart de zéro : on peut tricoter deux fois le même modèle. */
export function restart(stored: StoredPattern): void {
  const expanded = expandPattern(stored.pattern, state.size);
  openPattern(stored, newProject(expanded));
  toast('Nouveau tricot commencé, la progression repart à zéro.');
}
