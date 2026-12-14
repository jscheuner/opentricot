/**
 * Essai de bout en bout de la synchronisation, avec deux « appareils »
 * (deux profils de navigateur séparés) et l'Odoo local (dossier odoo/).
 *
 *   cd odoo && docker compose up -d     # Odoo sur http://localhost:8069
 *   npm run build && npm run serve      # application sur http://localhost:8137
 *   node tools/sync-smoke.js
 *
 * Crée un compte de test jetable, commence un tricot sur l'appareil A,
 * le retrouve sur l'appareil B, avance sur B, revoit la position sur A,
 * puis vérifie qu'une suppression se propage.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.BASE ?? 'http://localhost:8137';
const BROWSER = process.env.CHROME ?? 'chromium';
const PORT = 9223;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function socketClient(url) {
  const socket = new WebSocket(url);
  const pending = new Map();
  const problems = [];
  let id = 0;
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') {
      problems.push(message.params.exceptionDetails.exception?.description ?? 'exception');
    }
  });
  const ready = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve);
    socket.addEventListener('error', reject);
  });
  const send = async (method, params = {}) => {
    await ready;
    const messageId = ++id;
    socket.send(JSON.stringify({ id: messageId, method, params }));
    return new Promise((resolve, reject) => pending.set(messageId, { resolve, reject }));
  };
  return { send, problems, close: () => socket.close() };
}

async function browserSocket() {
  for (let i = 0; i < 60; i++) {
    try {
      const info = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
      return info.webSocketDebuggerUrl;
    } catch {
      await sleep(250);
    }
  }
  throw new Error('Chromium n’a pas répondu.');
}

/** Un « appareil » : un contexte de navigation isolé (stockage, cookies) et sa page. */
async function device(browser, name) {
  const { browserContextId } = await browser.send('Target.createBrowserContext');
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const page = socketClient(`ws://127.0.0.1:${PORT}/devtools/page/${targetId}`);
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  const evaluate = async (expression) => {
    const result = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(`${name} : ${result.exceptionDetails.exception?.description ?? expression}`);
    return result.result.value;
  };
  const waitFor = async (expression, what, timeout = 15000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (await evaluate(expression)) return;
      await sleep(200);
    }
    const shown = (await evaluate('document.body.innerText')).replace(/\s+/g, ' ').slice(-400);
    throw new Error(`${name} : délai dépassé en attendant ${what}\n  écran : …${shown}`);
  };
  const text = () => evaluate('document.body.innerText');
  const click = async (label) => {
    // Les cartes de l'accueil se remplissent juste après l'affichage (lecture du stockage).
    const find = `[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === ${JSON.stringify(label)})`;
    await waitFor(find, `le bouton « ${label} »`, 5000).catch(() => undefined);
    return clickNow(label);
  };
  const clickNow = (label) =>
    evaluate(`(() => {
      const b = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)});
      if (!b) throw new Error('bouton introuvable : ' + ${JSON.stringify(label)});
      b.click();
    })()`);
  const fill = (label, value) =>
    evaluate(`(() => {
      const l = [...document.querySelectorAll('label.field')].find((l) => l.textContent.startsWith(${JSON.stringify(label)}));
      if (!l) throw new Error('champ introuvable : ' + ${JSON.stringify(label)});
      const input = l.querySelector('input');
      input.value = ${JSON.stringify(value)};
    })()`);
  const goto = async (hash) => {
    await page.send('Page.navigate', { url: `${BASE}/${hash}` });
    await waitFor(`document.readyState === 'complete' && !!document.querySelector('#view')`, 'la page');
  };
  const projectLine = () =>
    evaluate(`[...document.querySelectorAll('.card--project .card-meta')].map((n) => n.textContent).join(' | ')`);
  // Le compte se gère dans une fenêtre ouverte par le bouton de profil du bandeau.
  const openAccount = async () => {
    await waitFor(`!!document.querySelector('.account-btn')`, 'le bouton du compte');
    await evaluate(`document.querySelector('.account-btn').click()`);
    await waitFor(`!!document.querySelector('dialog.dialog[open]')`, 'la fenêtre du compte');
  };
  const closeAccount = () => evaluate(`document.querySelector('dialog.dialog')?.close()`);
  const signedIn = `!!document.querySelector('#sync-badge')`;
  const syncAndWait = async () => {
    await openAccount();
    await click('Synchroniser maintenant');
    await waitFor(`/Synchronisé à/.test(document.body.innerText) && !/Synchronisation en cours/.test(document.body.innerText)`, 'la synchronisation');
    await closeAccount();
  };
  return { page, evaluate, waitFor, text, click, fill, goto, projectLine, syncAndWait, openAccount, closeAccount, signedIn };
}

const profile = await mkdtemp(join(tmpdir(), 'opentricot-sync-'));
const chromium = spawn(
  BROWSER,
  ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'],
  { stdio: 'ignore' },
);
let failed = false;
const step = (message) => console.log(`✓ ${message}`);

try {
  const browser = socketClient(await browserSocket());
  const A = await device(browser, 'appareil A');
  const B = await device(browser, 'appareil B');
  const email = `essai-${Date.now()}@test.local`;
  const password = 'tricot-essai-1';

  // A : un tricot commencé hors connexion, 7 mailles faites
  await A.goto('#/accueil');
  await A.click('Charger');
  await A.waitFor(`location.hash.startsWith('#/suivi')`, 'le mode suivi');
  for (let i = 0; i < 7; i++) {
    await A.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))`);
  }
  await sleep(600); // enregistrement local (400 ms)

  // A : création du compte
  await A.goto('#/accueil');
  await A.openAccount();
  await A.click('Créer un compte');
  await A.fill('Nom', 'Essai synchronisation');
  await A.fill('E-mail', email);
  await A.fill('Mot de passe', password);
  await A.click('Créer mon compte');
  await A.waitFor(A.signedIn, 'la connexion');
  step(`compte créé et connecté sur A (${email})`);

  // A : envoi au compte du tricot commencé avant la connexion
  await A.goto('#/accueil');
  await A.syncAndWait();
  const onA = await A.projectLine();
  step(`A : ${onA}`);

  // Bibliothèque : connecté, plus d'exemples ; ses modèles en ligne, à proposer
  await A.goto('#/accueil');
  if (await A.evaluate(`[...document.querySelectorAll('h2')].some((n) => n.textContent === 'Exemples')`)) {
    throw new Error('les exemples sont encore affichés une fois connecté');
  }
  await A.goto('#/bibliotheque');
  await A.waitFor(`/Mes modèles en ligne \\(1\\)/.test(document.body.innerText)`, 'mes modèles en ligne');
  await A.evaluate('window.confirm = () => true');
  await A.click('Proposer à la bibliothèque');
  await A.waitFor(`/En attente de modération/.test(document.body.innerText)`, 'la proposition');
  await A.click('Retirer de la bibliothèque');
  await A.waitFor(`/Privé/.test(document.body.innerText) && !/En attente/.test(document.body.innerText)`, 'le retrait');
  step('bibliothèque : exemples masqués une fois connecté, modèle proposé puis retiré');
  await A.goto('#/accueil');

  // B, sans compte : exemples visibles, bibliothèque publique seulement
  await B.goto('#/accueil');
  await B.waitFor(`[...document.querySelectorAll('h2')].some((n) => n.textContent === 'Exemples')`, 'les exemples');
  await B.goto('#/bibliotheque');
  await B.waitFor(`/Modèles publics \\(/.test(document.body.innerText) && /Connectez-vous/.test(document.body.innerText)`, 'la bibliothèque publique');
  if (await B.evaluate(`/Mes modèles en ligne/.test(document.body.innerText)`)) throw new Error('B voit des modèles privés sans compte');
  step('bibliothèque sans compte : modèles publics seulement');

  // B : connexion au même compte, le tricot arrive
  await B.goto('#/accueil');
  await B.openAccount();
  await B.fill('E-mail', email);
  await B.fill('Mot de passe', password);
  await B.click('Se connecter');
  await B.waitFor(B.signedIn, 'la connexion');
  await B.waitFor(`document.querySelectorAll('.card--project').length > 0`, 'le tricot de A');
  const onB = await B.projectLine();
  if (onB !== onA) throw new Error(`B voit « ${onB} », A avait « ${onA} »`);
  step(`B retrouve le même tricot et la même position`);

  // Les deux en mode suivi : A tricote, B suit tout seul (sans rien toucher)
  const position = `document.querySelector('.fs-pos')?.textContent ?? ''`;
  await B.click('Reprendre');
  await B.waitFor(`location.hash.startsWith('#/suivi') && !!document.querySelector('.fs-pos')`, 'le suivi sur B');
  await A.click('Reprendre le suivi');
  await A.waitFor(`location.hash.startsWith('#/suivi') && !!document.querySelector('.fs-pos')`, 'le suivi sur A');
  for (let i = 0; i < 4; i++) {
    await A.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))`);
    await sleep(150);
  }
  const live = await A.evaluate(position);
  const started = Date.now();
  await B.waitFor(`(${position}) === ${JSON.stringify(live)}`, `« ${live} » sur B`, 30000);
  step(`B affiche « ${live} » ${((Date.now() - started) / 1000).toFixed(1)} s après le dernier +1 sur A, sans rien toucher`);
  await A.goto('#/accueil');
  await B.goto('#/accueil');

  // B avance de 3 mailles ; A le voit
  await B.click('Reprendre');
  await B.waitFor(`location.hash.startsWith('#/suivi')`, 'le mode suivi');
  for (let i = 0; i < 3; i++) {
    await B.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))`);
  }
  await sleep(600);
  await B.goto('#/accueil');
  await B.syncAndWait();
  const onB2 = await B.projectLine();
  await A.syncAndWait();
  await A.waitFor(`[...document.querySelectorAll('.card--project .card-meta')].map((n) => n.textContent).join(' | ') === ${JSON.stringify(onB2)}`, 'la position de B');
  step(`A reçoit la progression faite sur B : ${onB2}`);

  // A oublie le projet ; il disparaît de B
  await A.evaluate('window.confirm = () => true');
  await A.click('Oublier');
  await sleep(300);
  await A.syncAndWait();
  await B.syncAndWait();
  await B.waitFor(`document.querySelectorAll('.card--project').length === 0`, 'la suppression');
  step('la suppression faite sur A se propage à B');

  // Déconnexion : les données restent sur l'appareil
  await B.openAccount();
  await B.click('Se déconnecter');
  await B.waitFor(`!(${B.signedIn})`, 'la déconnexion');
  await B.waitFor(`/Écharpe/.test(document.body.innerText)`, 'le modèle encore là');
  step('après déconnexion, le modèle reste sur B');

  const problems = [...A.page.problems, ...B.page.problems];
  if (problems.length) throw new Error(`erreurs JavaScript : ${problems.join(' ; ')}`);
  browser.close();
} catch (error) {
  failed = true;
  console.error(`✗ ${error.message}`);
} finally {
  chromium.kill();
  await sleep(300);
  await rm(profile, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
