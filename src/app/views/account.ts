/**
 * Bloc « Compte et synchronisation » de l'accueil. Entièrement facultatif :
 * sans compte, l'application fonctionne de la même façon, hors ligne.
 */

import { h, toast } from '../dom.js';
import {
  apiUrl,
  defaultApiUrl,
  login,
  logout,
  onSyncChange,
  setApiUrl,
  signup,
  sync,
  syncNow,
} from '../sync.js';

type Mode = 'login' | 'signup';
let mode: Mode = 'login';

function timeLabel(iso: string): string {
  const date = new Date(iso);
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? `à ${date.toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' })}`
    : `le ${date.toLocaleDateString('fr-CH')}`;
}

function statusLine(): string {
  switch (sync.status) {
    case 'syncing':
      return 'Synchronisation en cours…';
    case 'offline':
      return 'Hors ligne : vos changements partiront au retour du réseau.';
    case 'error':
      return sync.error ?? 'La synchronisation a échoué.';
    default:
      return sync.last ? `Synchronisé ${timeLabel(sync.last)}.` : 'Pas encore synchronisé.';
  }
}

function field(label: string, input: HTMLInputElement): HTMLElement {
  return h('label', { class: 'field' }, h('span', { text: label }), input);
}

function connected(): HTMLElement {
  const account = sync.account!;
  return h(
    'div',
    { class: 'account' },
    h('p', {}, 'Connecté : ', h('b', { text: account.name }), ` (${account.login})`),
    h('p', {
      class: `account-status account-status--${sync.status}`,
      text: statusLine(),
      attrs: { role: 'status', 'aria-live': 'polite' },
    }),
    h(
      'div',
      { class: 'card-actions' },
      h('button', {
        class: 'btn btn--primary',
        text: 'Synchroniser maintenant',
        attrs: { disabled: sync.status === 'syncing' },
        on: { click: () => void syncNow() },
      }),
      h('button', {
        class: 'btn',
        text: 'Se déconnecter',
        title: 'Vos modèles et tricots restent sur cet appareil',
        on: {
          click: () =>
            void logout().then(() => toast('Déconnecté. Vos données restent sur cet appareil.')),
        },
      }),
    ),
  );
}

function form(): HTMLElement {
  const name = h('input', { attrs: { type: 'text', autocomplete: 'name', required: true } });
  const email = h('input', { attrs: { type: 'email', autocomplete: 'email', required: true, inputmode: 'email' } });
  const password = h('input', {
    attrs: {
      type: 'password',
      required: true,
      minlength: mode === 'signup' ? 8 : undefined,
      autocomplete: mode === 'signup' ? 'new-password' : 'current-password',
    },
  });
  const server = h('input', { attrs: { type: 'url', value: apiUrl(), placeholder: defaultApiUrl() } });
  const submit = h('button', {
    class: 'btn btn--primary',
    text: mode === 'signup' ? 'Créer mon compte' : 'Se connecter',
    attrs: { type: 'submit' },
  });
  const message = h('p', { class: 'account-status account-status--error', attrs: { role: 'alert' } });
  if (sync.status === 'error' && sync.error) message.textContent = sync.error; // ex. session expirée

  const node = h(
    'form',
    {
      class: 'account',
      on: {
        submit: (event) => {
          event.preventDefault();
          setApiUrl(server.value);
          submit.disabled = true;
          message.textContent = '';
          const done =
            mode === 'signup'
              ? signup(name.value.trim(), email.value.trim(), password.value)
              : login(email.value.trim(), password.value);
          done
            .then(() => toast(mode === 'signup' ? 'Compte créé : synchronisation activée.' : 'Connecté : synchronisation activée.'))
            .catch((error: Error) => {
              message.textContent = error.message;
              submit.disabled = false;
            });
        },
      },
    },
    h('p', {
      class: 'muted',
      text: 'Facultatif. Un compte gratuit sauvegarde vos modèles et vos tricots en ligne, pour commencer sur la tablette et continuer sur le téléphone. Sans compte, tout fonctionne sur cet appareil.',
    }),
    h(
      'div',
      { class: 'account-fields' },
      mode === 'signup' ? field('Nom', name) : null,
      field('E-mail', email),
      field(mode === 'signup' ? 'Mot de passe (8 caractères au moins)' : 'Mot de passe', password),
    ),
    h(
      'details',
      { class: 'account-advanced' },
      h('summary', { text: 'Serveur' }),
      field('Adresse du serveur (Odoo avec le module tricot)', server),
    ),
    message,
    h(
      'div',
      { class: 'card-actions' },
      submit,
      h('button', {
        class: 'btn btn--ghost',
        text: mode === 'signup' ? 'J’ai déjà un compte' : 'Créer un compte',
        attrs: { type: 'button' },
        on: {
          click: () => {
            mode = mode === 'signup' ? 'login' : 'signup';
            node.replaceWith(form());
          },
        },
      }),
    ),
  );
  return node;
}

/** Le bloc complet ; il se redessine seul quand l'état du compte change. */
export function accountBlock(): HTMLElement {
  const section = h('section', { class: 'block', attrs: { id: 'compte' } });
  const draw = (): void => {
    if (!section.isConnected && section.childElementCount > 0) {
      stop();
      return;
    }
    // Pendant la saisie, on ne remplace pas le formulaire sous les doigts.
    if (!sync.account && section.querySelector('form')) return;
    section.replaceChildren(
      h('h2', { text: 'Compte et synchronisation' }),
      sync.account ? connected() : form(),
    );
  };
  const stop = onSyncChange(draw);
  draw();
  return section;
}
