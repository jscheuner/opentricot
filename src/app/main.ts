/**
 * Point d'entrée de l'application : navigation et chargement du dernier modèle.
 * Tout tourne dans le navigateur ; aucun serveur n'est nécessaire.
 */

import { afterPaint, h, loader, toast } from './dom.js';
import { openPattern, saveOnExit, setSize, state, subscribe } from './state.js';
import { getPattern, getProject, listProjects, prefs } from './store.js';
import * as home from './views/home.js';
import * as follow from './views/follow.js';
import * as instructions from './views/instructions.js';
import * as chart from './views/chart.js';
import * as editor from './views/editor.js';
import * as library from './views/library.js';
import { openPrintView } from './print.js';
import { onSyncChange, startSync, sync } from './sync.js';
import { openAccountDialog } from './views/account.js';
import { icon, type IconName } from './icons.js';

interface Route {
  id: string;
  label: string;
  icon: IconName;
  render: (container: HTMLElement) => void;
  needsPattern: boolean;
  /** Page hors des onglets : l'onglet indiqué reste allumé. */
  under?: string;
}

const ROUTES: Route[] = [
  { id: 'accueil', label: 'Accueil', icon: 'home', render: home.render, needsPattern: false },
  { id: 'suivi', label: 'Suivi', icon: 'follow', render: follow.render, needsPattern: true },
  { id: 'explications', label: 'Explications', icon: 'text', render: instructions.render, needsPattern: true },
  { id: 'diagramme', label: 'Diagramme', icon: 'grid', render: chart.render, needsPattern: true },
  { id: 'editeur', label: 'Éditeur', icon: 'pencil', render: editor.render, needsPattern: true },
  { id: 'bibliotheque', label: 'Bibliothèque', icon: 'library', render: library.render, needsPattern: false, under: 'accueil' },
];

function currentRoute(): Route {
  const id = location.hash.replace(/^#\/?/, '').split('?')[0] || 'accueil';
  return ROUTES.find((route) => route.id === id) ?? ROUTES[0]!;
}

function renderNav(): void {
  const nav = document.querySelector('#nav')!;
  const route = currentRoute();
  nav.replaceChildren(
    ...ROUTES.filter((item) => !item.under).map((item) =>
      h(
        'a',
        {
          class: `nav-link${item.id === (route.under ?? route.id) ? ' nav-link--on' : ''}${item.needsPattern && !state.stored ? ' nav-link--idle' : ''}`,
          attrs: { href: `#/${item.id}`, 'aria-current': item.id === route.id ? 'page' : undefined },
        },
        icon(item.icon, 'nav-icon'),
        h('span', { class: 'nav-label', text: item.label }),
      ),
    ),
  );

  const bar = document.querySelector('#patternbar')!;
  if (!state.stored) {
    bar.replaceChildren(syncButton(), themeButton());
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
      : h('span', { class: 'bar-size bar-size--single', text: sizes[0]?.label ?? '' }),
    h(
      'button',
      {
        class: 'btn icon-btn',
        title: 'Imprimer ou enregistrer en PDF',
        attrs: { 'aria-label': 'Imprimer ou enregistrer en PDF' },
        on: { click: () => openPrintView() },
      },
      icon('print'),
      h('span', { class: 'icon-btn-label', text: 'PDF' }),
    ),
    syncButton(),
    themeButton(),
  );
}

/**
 * Bouton du compte, en haut à droite : ouvre la fenêtre de connexion. Avec un
 * compte, il porte aussi le témoin de synchronisation : on voit d'un coup
 * d'œil, pendant le suivi, que la dernière maille est bien partie.
 */
function syncButton(): HTMLElement {
  const signedIn = !!sync.account;
  const button = h(
    'button',
    {
      class: `btn icon-btn account-btn${signedIn ? ' sync-btn' : ''}`,
      attrs: signedIn ? { id: 'sync-badge' } : { 'aria-label': 'Se connecter (facultatif)' },
      title: signedIn ? '' : 'Se connecter ou créer un compte (facultatif)',
      on: { click: () => openAccountDialog() },
    },
    icon('user'),
    signedIn ? h('span', { class: 'sync-dot', attrs: { 'aria-hidden': 'true' } }) : null,
  );
  if (signedIn) paintSync(button);
  return button;
}

function paintSync(button: HTMLElement): void {
  const time = sync.last
    ? new Date(sync.last).toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '';
  // Un symbole en plus de la couleur (daltonisme) : ✓ … ✕ !
  const [mark, label] =
    sync.status === 'syncing'
      ? ['…', 'Synchronisation en cours…']
      : sync.status === 'offline'
        ? ['✕', 'Hors ligne : la progression partira au retour du réseau']
        : sync.status === 'error'
          ? ['!', sync.error ?? 'La synchronisation a échoué']
          : ['✓', time ? `Synchronisé à ${time}` : 'Synchronisé'];
  const dot = button.querySelector('.sync-dot');
  if (dot) dot.textContent = mark;
  button.dataset['status'] = sync.status;
  const who = sync.account ? `${sync.account.name} · ` : '';
  button.title = `${who}${label} (toucher pour le compte)`;
  button.setAttribute('aria-label', `Compte : ${who}${label}`);
}

/** Thème clair par défaut ; le sombre se choisit ici et reste mémorisé. */
function applyTheme(theme: 'light' | 'dark'): void {
  if (theme === 'dark') document.documentElement.dataset['theme'] = 'dark';
  else delete document.documentElement.dataset['theme'];
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0f1012' : '#2e3036');
}

function themeButton(): HTMLElement {
  const dark = document.documentElement.dataset['theme'] === 'dark';
  return h(
    'button',
    {
      class: 'btn icon-btn theme-btn',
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
    },
    icon(dark ? 'sun' : 'moon'),
  );
}

/** Vues dont la construction peut prendre du temps sur un grand modèle. */
const SLOW_VIEWS = new Set(['editeur', 'diagramme']);
let lastRoute = '';
let renderToken = 0;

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
  const arriving = lastRoute !== route.id;
  lastRoute = route.id;
  if (arriving && SLOW_VIEWS.has(route.id)) {
    // Vue longue à construire : la pelote d'abord, puis la vue une fois l'écran dessiné.
    const token = ++renderToken;
    view.replaceChildren(loader(route.id === 'editeur' ? 'Ouverture de l’éditeur…' : 'Dessin du diagramme…'));
    renderNav();
    afterPaint(() => {
      if (token === renderToken) route.render(view);
    });
    return;
  }
  renderToken++;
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
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {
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
  // Sans compte, ne fait rien : l'application reste entièrement locale.
  startSync();
  let signedIn = !!sync.account;
  onSyncChange(() => {
    const badge = document.querySelector<HTMLElement>('#sync-badge');
    // Connexion ou déconnexion : le témoin apparaît ou disparaît, et l'accueil
    // (exemples ou non) et la bibliothèque (ses modèles ou non) changent.
    if (signedIn !== !!sync.account) {
      signedIn = !!sync.account;
      if (['accueil', 'bibliotheque'].includes(currentRoute().id)) renderRoute();
      else renderNav();
    } else if (!badge !== !sync.account) renderNav();
    else if (badge) paintSync(badge);
  });
}

void start();
