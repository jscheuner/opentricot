/**
 * Point d'entrée de l'application : navigation et chargement du dernier modèle.
 * Tout tourne dans le navigateur ; aucun serveur n'est nécessaire.
 */

import { h, toast } from './dom.js';
import { openPattern, saveOnExit, setSize, state, subscribe } from './state.js';
import { getPattern, getProject, listProjects, prefs } from './store.js';
import * as home from './views/home.js';
import * as follow from './views/follow.js';
import * as instructions from './views/instructions.js';
import * as chart from './views/chart.js';
import * as editor from './views/editor.js';
import { openPrintView } from './print.js';

interface Route {
  id: string;
  label: string;
  render: (container: HTMLElement) => void;
  needsPattern: boolean;
}

const ROUTES: Route[] = [
  { id: 'accueil', label: 'Accueil', render: home.render, needsPattern: false },
  { id: 'suivi', label: 'Suivi', render: follow.render, needsPattern: true },
  { id: 'explications', label: 'Explications', render: instructions.render, needsPattern: true },
  { id: 'diagramme', label: 'Diagramme', render: chart.render, needsPattern: true },
  { id: 'editeur', label: 'Éditeur', render: editor.render, needsPattern: true },
];

function currentRoute(): Route {
  const id = location.hash.replace(/^#\/?/, '').split('?')[0] || 'accueil';
  return ROUTES.find((route) => route.id === id) ?? ROUTES[0]!;
}

function renderNav(): void {
  const nav = document.querySelector('#nav')!;
  const route = currentRoute();
  nav.replaceChildren(
    ...ROUTES.map((item) =>
      h('a', {
        class: `nav-link${item.id === route.id ? ' nav-link--on' : ''}`,
        text: item.label,
        attrs: { href: `#/${item.id}`, 'aria-current': item.id === route.id ? 'page' : undefined },
      }),
    ),
  );

  const bar = document.querySelector('#patternbar')!;
  if (!state.stored) {
    bar.replaceChildren(themeButton());
    return;
  }
  const sizes = state.stored.pattern.sizes;
  bar.replaceChildren(
    h('span', { class: 'bar-title', text: state.stored.pattern.title }),
    sizes.length > 1
      ? h(
          'label',
          { class: 'bar-size' },
          h('span', { class: 'bar-size-word', text: 'Taille ' }),
          h(
            'select',
            {
              on: {
                change: (event) => setSize((event.target as HTMLSelectElement).value),
              },
            },
            sizes.map((size) =>
              h('option', { text: size.label, attrs: { value: size.id, selected: size.id === state.size } }),
            ),
          ),
        )
      : h('span', { class: 'bar-size', text: sizes[0]?.label ?? '' }),
    h('button', { class: 'btn btn--ghost', text: '🖨 PDF', on: { click: () => openPrintView() } }),
    themeButton(),
  );
}

/** Thème clair par défaut ; le sombre se choisit ici et reste mémorisé. */
function applyTheme(theme: 'light' | 'dark'): void {
  if (theme === 'dark') document.documentElement.dataset['theme'] = 'dark';
  else delete document.documentElement.dataset['theme'];
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0f1012' : '#2e3036');
}

function themeButton(): HTMLElement {
  const dark = document.documentElement.dataset['theme'] === 'dark';
  return h('button', {
    class: 'btn btn--ghost theme-btn',
    text: dark ? '☀' : '☾',
    title: dark ? 'Passer au thème clair' : 'Passer au thème sombre',
    attrs: { 'aria-label': dark ? 'Passer au thème clair' : 'Passer au thème sombre' },
    on: {
      click: () => {
        const next = dark ? 'light' : 'dark';
        prefs.set('theme', next);
        applyTheme(next);
        renderNav();
      },
    },
  });
}

function renderRoute(): void {
  const route = currentRoute();
  document.body.dataset['view'] = route.id;
  const view = document.querySelector<HTMLElement>('#view')!;
  if (route.needsPattern && !state.stored) {
    view.replaceChildren(
      h(
        'div',
        { class: 'empty' },
        h('p', { text: 'Aucun modèle ouvert.' }),
        h('button', { class: 'btn btn--primary', text: 'Aller à l’accueil', on: { click: () => (location.hash = '#/accueil') } }),
      ),
    );
    renderNav();
    return;
  }
  if (route.id !== 'suivi') follow.releaseWakeLock();
  route.render(view);
  renderNav();
}

async function restoreLast(): Promise<void> {
  const id = prefs.get('lastPattern');
  if (!id) return;
  const stored = await getPattern(id);
  if (!stored) return;
  const projects = await listProjects();
  const project = projects
    .filter((p) => p.patternId === stored.pattern.id)
    .sort((a, b) => b.modified.localeCompare(a.modified))[0];
  openPattern(stored, project ? await getProject(project.id) : undefined);
}

function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.register('sw.js').catch(() => {
    /* le mode hors ligne n'est pas disponible, l'application fonctionne quand même */
  });
}

export async function start(): Promise<void> {
  applyTheme(prefs.get('theme') === 'dark' ? 'dark' : 'light');
  saveOnExit();
  window.addEventListener('hashchange', renderRoute);
  subscribe(() => renderRoute());
  if (!location.hash) location.hash = '#/accueil';
  renderRoute();
  try {
    await restoreLast();
  } catch {
    toast('Impossible de rouvrir le dernier modèle.', 'error');
  }
  registerServiceWorker();
}

void start();
