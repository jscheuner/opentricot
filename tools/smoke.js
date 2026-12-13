/**
 * Test de fumée de l'interface : lance Chromium sans fenêtre, ouvre
 * l'application, charge un exemple, avance de quelques mailles et visite
 * tous les écrans en vérifiant qu'aucune erreur n'apparaît.
 *
 *   node tools/smoke.js
 *   BASE=http://localhost:8137 SHOT=/tmp/suivi.png node tools/smoke.js
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.BASE ?? 'http://localhost:8137';
const BROWSER = process.env.CHROME ?? 'chromium';
const PORT = 9222;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function cdpTarget() {
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await response.json();
      const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* le navigateur démarre encore */
    }
    await sleep(250);
  }
  throw new Error('Chromium n’a pas répondu sur le port de débogage.');
}

function connect(url) {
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
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      problems.push(message.params.exceptionDetails.exception?.description ?? 'exception');
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      problems.push(message.params.args.map((a) => a.value ?? a.description).join(' '));
    }
  });

  const ready = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve);
    socket.addEventListener('error', reject);
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      id += 1;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });

  return { ready, send, problems, close: () => socket.close() };
}

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? '✔' : '✖'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
}

/** Démarre le serveur de développement si BASE ne répond pas déjà. */
async function ensureServer() {
  try {
    const response = await fetch(`${BASE}/index.html`);
    if (response.ok) return undefined;
  } catch {
    /* personne n'écoute : on démarre le nôtre */
  }
  const port = new URL(BASE).port || '8137';
  const server = spawn(process.execPath, ['tools/serve.js'], {
    env: { ...process.env, PORT: port },
    stdio: 'ignore',
  });
  for (let i = 0; i < 40; i++) {
    await sleep(150);
    try {
      if ((await fetch(`${BASE}/index.html`)).ok) return server;
    } catch {
      /* encore en train de démarrer */
    }
  }
  server.kill();
  throw new Error(`Le serveur n’a pas démarré sur ${BASE}.`);
}

const server = await ensureServer();
const profile = await mkdtemp(join(tmpdir(), 'opentricot-smoke-'));
const browser = spawn(
  BROWSER,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--disable-gpu',
    `--window-size=${process.env.WINDOW ?? '390,844'}`,
    `${BASE}/#/accueil`,
  ],
  { stdio: 'ignore' },
);

try {
  const page = connect(await cdpTarget());
  await page.ready;
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  // Le thème clair est le défaut, même avec un système en sombre.
  await page.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'dark' }],
  });

  const evaluate = async (expression) => {
    const result = await page.send('Runtime.evaluate', {
      expression: `(async () => { ${expression} })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? 'erreur d’évaluation');
    }
    return result.result.value;
  };

  const waitFor = async (expression, label) => {
    for (let i = 0; i < 80; i++) {
      if (await evaluate(`return !!(${expression});`)) return true;
      await sleep(100);
    }
    check(label, false, 'délai dépassé');
    return false;
  };

  await waitFor(`document.querySelector('#patterns .card, #patterns .muted')`, 'accueil rendu');
  const bg = () => evaluate(`return getComputedStyle(document.body).backgroundColor;`);
  check('thème clair par défaut (système en sombre)', (await bg()) === 'rgb(250, 250, 248)', await bg());
  if (process.env.DARK) {
    await evaluate(`document.querySelector('.theme-btn').click(); return true;`);
    check('bouton : thème sombre', (await bg()) !== 'rgb(250, 250, 248)', await bg());
  }
  check('titre de l’application', (await evaluate('return document.title;')).includes('OpenTricot'));
  check(
    'exemples proposés',
    (await evaluate(`return [...document.querySelectorAll('.card h3')].map(n => n.textContent);`)).some((t) =>
      t.includes('Pull raglan'),
    ),
  );

  // Charger l'exemple du pull (2e carte d'exemple).
  await evaluate(`
    const cards = [...document.querySelectorAll('.block')].find(b => b.querySelector('h2')?.textContent === 'Exemples');
    const card = [...cards.querySelectorAll('.card')].find(c => c.querySelector('h3').textContent.includes('Pull raglan'));
    card.querySelector('button').click();
    return true;
  `);
  await waitFor(`location.hash === '#/suivi' && document.querySelector('.fs-instruction')`, 'passage au mode suivi');

  const first = await evaluate(`return {
    pos: document.querySelector('.fs-pos').textContent,
    instruction: document.querySelector('.fs-instruction').textContent,
    rows: document.querySelectorAll('.fs-chart .row:not(.row--head)').length,
    current: document.querySelectorAll('.fs-chart .c.cur').length,
    buttonHeight: document.querySelector('.fs-plus').getBoundingClientRect().height,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };`);
  check('position affichée', /Maille 1 \/ \d+/.test(first.pos), first.pos);
  check('instruction en cours', first.instruction.length > 3, first.instruction);
  check('suivi : lignes du diagramme', first.rows >= 2, `${first.rows} rangs`);
  check('suivi : maille en cours entourée', first.current === 1);
  check('bouton +1 ≥ 44 px', first.buttonHeight >= 44, `${first.buttonHeight} px`);
  check('pas de débordement horizontal', first.overflow <= 0, `${first.overflow} px`);

  // Avancer de 5 mailles puis reculer de 2.
  await evaluate(`
    const plus = document.querySelector('.fs-plus');
    for (let i = 0; i < 5; i++) document.querySelector('.fs-plus').click();
    for (let i = 0; i < 2; i++) document.querySelector('.fs-minus').click();
    return true;
  `);
  const after = await evaluate(`return document.querySelector('.fs-pos').textContent;`);
  check('+1 / −1 déplacent la position', /Maille 4 \//.test(after), after);

  // Fermeture juste après un +1 : la position doit être écrite sans attendre le délai.
  const saved = await evaluate(`
    document.querySelector('.fs-plus').click();
    dispatchEvent(new Event('pagehide'));
    await new Promise((r) => setTimeout(r, 60));
    const db = await new Promise((ok, ko) => { const q = indexedDB.open('opentricot'); q.onsuccess = () => ok(q.result); q.onerror = () => ko(q.error); });
    const all = await new Promise((ok) => { const q = db.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => ok(q.result); });
    const last = all.sort((a, b) => b.modified.localeCompare(a.modified))[0];
    document.querySelector('.fs-minus').click();
    return last?.position.stitch;
  `);
  check('fermeture : position écrite tout de suite', saved === 4, `maille enregistrée : ${saved === undefined ? 'aucune' : saved + 1}`);
  const persisted = await evaluate(`return navigator.storage?.persisted ? String(await navigator.storage.persisted()) : 'API absente';`);
  console.log(`  stockage persistant : ${persisted}`);

  // Le pas « Tour » puis +1 doit changer de rang (ici : passer à la partie suivante).
  await evaluate(`
    [...document.querySelectorAll('.fs-step')].find(b => /Tour|Rang/.test(b.textContent)).click();
    return true;
  `);
  await sleep(80);
  await evaluate(`document.querySelector('.fs-plus').click(); return true;`);
  await sleep(80);
  const rowStep = await evaluate(`return {
    pos: document.querySelector('.fs-pos').textContent,
    part: document.querySelector('.fs-part').textContent,
  };`);
  check('pas « Tour » change de rang', rowStep.pos !== after && /Maille 1 \//.test(rowStep.pos), `${rowStep.part} · ${rowStep.pos}`);

  const capture = async (name) => {
    if (!process.env.SHOTS) return;
    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(`${process.env.SHOTS}/${name}.png`, Buffer.from(shot.data, 'base64'));
  };
  if (process.env.SHOT) {
    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(process.env.SHOT, Buffer.from(shot.data, 'base64'));
    console.log(`  capture : ${process.env.SHOT}`);
  }
  await capture('suivi');

  // Les autres écrans.
  for (const [hash, selector, label] of [
    ['#/explications', '.rows .row-line', 'explications générées'],
    ['#/diagramme', '.parts .row .c', 'diagramme en carrés'],
    ['#/editeur', '.part-edit', 'éditeur'],
  ]) {
    await evaluate(`location.hash = '${hash}'; return true;`);
    await waitFor(`document.querySelector('${selector}')`, label);
    check(label, !!(await evaluate(`return !!document.querySelector('${selector}');`)));
    await capture(hash.replace('#/', ''));
  }

  // Explications : la progression du suivi y est reportée.
  await evaluate(`location.hash = '#/explications'; return true;`);
  await waitFor(`document.querySelector('.row-line--current')`, 'rang en cours dans les explications');
  const progress = await evaluate(`return {
    done: document.querySelectorAll('.row-line--done').length,
    current: document.querySelectorAll('.row-line--current').length,
    here: document.querySelector('.row-here')?.textContent ?? '',
    tag: document.querySelector('.part-tag--cur')?.textContent ?? '',
  };`);
  check('explications : rangs tricotés estompés', progress.done >= 1, `${progress.done} rang(s)`);
  check('explications : un seul rang en cours', progress.current === 1, progress.here);
  check('explications : partie en cours signalée', progress.tag === 'en cours');
  await evaluate(`location.hash = '#/editeur'; return true;`);
  await waitFor(`document.querySelector('.part-edit')`, 'éditeur rechargé');

  check(
    'comptes vérifiés dans l’éditeur',
    (await evaluate(`return document.querySelector('.alert strong')?.textContent ?? '';`)).includes('vérifiés'),
  );

  // Retour au suivi : la position doit avoir été conservée.
  await evaluate(`location.hash = '#/suivi'; return true;`);
  await waitFor(`document.querySelector('.fs-pos')`, 'retour au suivi');
  const back = await evaluate(`return document.querySelector('.fs-pos').textContent;`);
  check('position conservée', back === rowStep.pos, back);

  // Export PDF : la vue d'impression est construite depuis le moteur.
  await evaluate(`location.hash = '#/explications'; return true;`);
  await waitFor(`document.querySelector('.rows .row-line')`, 'explications rechargées');
  await evaluate(`
    [...document.querySelectorAll('button')].find(b => b.textContent.includes('Imprimer')).click();
    return true;
  `);
  await waitFor(`document.querySelector('#print-root .print-chart svg')`, 'vue d’impression');
  const print = await evaluate(`return {
    titre: document.querySelector('#print-root h1')?.textContent ?? '',
    rangs: document.querySelectorAll('#print-root .print-rows li').length,
    diagrammes: document.querySelectorAll('#print-root .print-chart svg').length,
    legende: document.querySelectorAll('#print-root .legend tr').length,
  };`);
  check('PDF : page de garde', print.titre.includes('Pull raglan'), print.titre);
  check('PDF : explications', print.rangs > 20, `${print.rangs} lignes`);
  check('PDF : diagrammes vectoriels', print.diagrammes >= 5, `${print.diagrammes} diagrammes`);
  check('PDF : légende', print.legende >= 4, `${print.legende} symboles`);
  await evaluate(`document.querySelector('#print-root')?.remove(); document.body.classList.remove('printing'); return true;`);

  await evaluate(`location.hash = '#/accueil'; return true;`);
  await waitFor(`document.querySelector('#patterns .card')`, 'retour accueil');
  await capture('accueil');

  await sleep(200);
  check('aucune erreur dans la console', page.problems.length === 0, page.problems.join(' | '));
  page.close();
} finally {
  browser.kill();
  server?.kill();
  await sleep(300);
  await rm(profile, { recursive: true, force: true, maxRetries: 5 }).catch(() => undefined);
}

console.log(failures === 0 ? '\nTest de fumée : tout est passé.' : `\nTest de fumée : ${failures} échec(s).`);
process.exit(failures === 0 ? 0 : 1);
