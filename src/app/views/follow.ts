/**
 * Mode suivi — pensé d'abord pour le téléphone, utilisable d'une main.
 *
 * Décisions de conception appliquées ici :
 *  - position « Tour 38 · Maille 53 / 170 » et nom de la section en cours ;
 *  - instruction en gros caractères + la maille suivante ;
 *  - contrôle visuel sur 2 rangs en dessous et 2 au-dessus, colonnes alignées ;
 *  - le tour entier, centré sur la maille en cours et défilant à l'horizontale
 *    (en paysage, l'écran plus large en montre davantage) ; séries longues
 *    résumées en 5 carrés + compteur ;
 *  - mini-carte du tour proportionnelle au nombre de mailles ;
 *  - deux boutons seulement, −1 et +1, qui suivent le sélecteur de pas.
 */

import {
  dueCounters,
  groupRows,
  move,
  positionInfo,
  rowWindow,
  columnPad,
  compactRowSlots,
  type CompactSlot,
  type ExpandedRow,
  randomId,
  stitchAt,
  stitchInstruction,
  type Step,
} from '../../engine/index.js';
import { getShow, slotContent } from '../chart-cells.js';
import { clear, h, toast } from '../dom.js';
import { icon } from '../icons.js';
import { setPosition, setStep, state, touchProject } from '../state.js';

let wakeLock: WakeLockSentinel | undefined;
/** La personne veut l'écran allumé : on le redemande au retour sur l'onglet. */
let wakeWanted = false;
let keysBound = false;

/** Le bouton « écran » reflète l'état réel du verrou, même s'il saute tout seul. */
function paintWake(): void {
  const on = !!wakeLock && !wakeLock.released;
  document.querySelectorAll<HTMLButtonElement>('.wake-btn').forEach((button) => {
    button.classList.toggle('wake-btn--on', on);
    button.setAttribute('aria-pressed', on ? 'true' : 'false');
    button.replaceChildren(icon(on ? 'sun' : 'moon'), h('span', { text: on ? 'Écran allumé' : 'Écran' }));
    button.title = on
      ? 'L’écran reste allumé pendant le suivi. Toucher pour le laisser s’éteindre.'
      : 'Garder l’écran allumé pendant le suivi';
  });
}

async function requestWakeLock(): Promise<boolean> {
  if (!('wakeLock' in navigator)) {
    toast(
      location.protocol === 'https:' || location.hostname === 'localhost'
        ? 'Ce navigateur ne permet pas de garder l’écran allumé.'
        : 'Garder l’écran allumé ne marche qu’en https (par ex. opentricot.org), pas sur une adresse locale en http.',
      'error',
    );
    return false;
  }
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    // Le système le relâche quand on change d'onglet ou que la batterie est faible.
    wakeLock.addEventListener('release', paintWake);
    return true;
  } catch {
    toast('Cet appareil refuse de garder l’écran allumé (batterie faible ?).', 'error');
    return false;
  }
}

/** Écran maintenu allumé pendant le tricot. */
async function toggleWakeLock(): Promise<void> {
  if (wakeLock && !wakeLock.released) {
    wakeWanted = false;
    await wakeLock.release().catch(() => undefined);
    wakeLock = undefined;
  } else {
    wakeWanted = await requestWakeLock();
  }
  paintWake();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wakeWanted && (!wakeLock || wakeLock.released) && location.hash.startsWith('#/suivi')) {
    void requestWakeLock().then(paintWake);
  }
});

export function releaseWakeLock(): void {
  wakeWanted = false;
  void wakeLock?.release().catch(() => undefined);
  wakeLock = undefined;
}

function step(delta: number): void {
  const { expanded, project } = state;
  if (!expanded || !project) return;
  setPosition(move(expanded, project.position, state.step, delta));
}

/** Télécommandes Bluetooth et pédales se présentent comme un clavier. */
function bindKeys(): void {
  if (keysBound) return;
  keysBound = true;
  document.addEventListener('keydown', (event) => {
    if (!location.hash.startsWith('#/suivi')) return;
    const target = event.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if ([' ', 'ArrowRight', 'ArrowDown', 'PageDown', 'Enter'].includes(event.key)) {
      event.preventDefault();
      step(1);
    } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(event.key)) {
      event.preventDefault();
      step(-1);
    }
  });
}

/**
 * Infobulle de la maille en cours, la même que celle du diagramme, posée
 * d'office sur le carré entouré après chaque +1 / −1 (maille, groupe ou rang).
 * Elle suit le carré quand on fait défiler et disparaît s'il sort de la vue.
 */
function currentTip(row: ExpandedRow, cursor: number): HTMLElement | undefined {
  const found = stitchAt(row, cursor);
  if (!found) return undefined;
  const name = found.section.name;
  return h(
    'div',
    { class: 'tip tip--follow', attrs: { role: 'status', 'aria-live': 'polite' } },
    h('b', { text: `Maille ${cursor + 1}${name ? ` · ${name}` : ''}` }),
    h('br'),
    h('span', { text: stitchInstruction(found.section, found.run) }),
  );
}

function placeTip(tip: HTMLElement, cell: HTMLElement, chart: HTMLElement, scroll: HTMLElement): void {
  const r = cell.getBoundingClientRect();
  const across = chart.getBoundingClientRect();
  const down = scroll.getBoundingClientRect();
  const visible =
    r.right > across.left && r.left < across.right && r.bottom > down.top && r.top < down.bottom;
  if (!visible) {
    tip.style.display = 'none';
    return;
  }
  tip.style.display = 'block';
  const w = tip.offsetWidth;
  const ht = tip.offsetHeight;
  const centre = r.left + r.width / 2;
  const left = Math.max(8, Math.min(centre - w / 2, innerWidth - w - 8));
  // Au-dessus du carré comme sur le diagramme, mais sans cacher le compteur
  // d'une série résumée (« 1 / 36 ») ; dessous s'il n'y a pas la place.
  const series = cell.closest<HTMLElement>('.grp');
  const above = series ? Math.min(r.top, series.getBoundingClientRect().top) : r.top;
  let top = above - ht - 8;
  const below = top < down.top;
  if (below) top = r.bottom + 10;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
  tip.style.setProperty('--arrow', `${Math.max(12, Math.min(centre - left, w - 12))}px`);
  tip.classList.toggle('tip--below', below);
}

/** La section (de gauche à droite) qui contient la maille `cursor`. */
function slotOf(slots: CompactSlot[], cursor: number): number {
  const index = slots.findIndex((slot) =>
    slot.items.some((it) => (it.kind === 'stitch' ? it.index === cursor : cursor >= it.first && cursor <= it.last)),
  );
  return Math.max(0, index);
}

/**
 * Contrôle visuel : 2 rangs en dessous, 2 au-dessus, dessinés comme le
 * diagramme (carrés colorés numérotés, séries résumées en 5 carrés), colonnes
 * alignées. Le tour est dessiné en entier : la carte défile à l'horizontale et
 * s'ouvre centrée sur la maille en cours, sans jamais cacher le reste du tour.
 */
function grid(rows: ExpandedRow[], current: ExpandedRow, cursor: number): HTMLElement {
  const show = getShow();
  const yarnColors = Object.fromEntries((state.expanded!.pattern.yarns ?? []).map((y) => [y.id, y.color ?? '']));
  const built = rows.map((row) => ({ row, slots: compactRowSlots(row) }));
  const cur = built.find((b) => b.row === current)!;
  const count = cur.slots.length;
  const span = count;
  const here = slotOf(cur.slots, cursor);
  const first = 0;
  const aligned = (slots: CompactSlot[]): boolean => slots.length === count;
  const total = (slots: CompactSlot[]): number => slots.reduce((n, sl) => n + sl.units, 0);

  // Même largeur partout et rang entier visible : mailles à leur place réelle (à plat).
  const physical =
    span === count && count > 1 && built.every((b) => aligned(b.slots) && total(b.slots) === total(cur.slots));
  const units = Array.from({ length: span }, (_, i) =>
    Math.max(...built.filter((b) => aligned(b.slots)).map((b) => b.slots[first + i]!.units)),
  );
  const width = units.reduce((n, u) => n + u, 0);
  const style = `--total:${width};--cols:${physical ? 0 : span - 1}`;
  const index = built.indexOf(cur);

  const lines: HTMLElement[] = [];
  if (count > 1) {
    lines.push(
      h(
        'div',
        { class: 'row row--head' },
        h('div', { class: 'lab fs-lab' }),
        h(
          'div',
          { class: 'cells-row', style },
          cur.slots.slice(first, first + span).map((slot, i) =>
            h('div', {
              class: `slot hd${first + i === here ? ' hd--cur' : ''}`,
              style: `--n:${physical ? slot.units : units[i]}`,
              text: slot.name ? `${slot.name}${slot.repeats > 1 ? ` ×${slot.repeats}` : ''}` : '',
            }),
          ),
        ),
      ),
    );
  }

  // Le rang le plus récent en haut, comme sur le diagramme.
  for (let k = built.length - 1; k >= 0; k--) {
    const { row, slots } = built[k]!;
    const isCurrent = row === current;
    const fits = aligned(slots);
    const shown = fits ? slots.slice(first, first + span) : slots;
    const rtl = row.side === 'rs';
    const nodes = shown.map((slot, i) => {
      const columns = fits && !physical;
      return h(
        'div',
        {
          class: `slot${columns ? '' : ' slot--all'}`,
          ...(columns ? { style: `--n:${units[i]};--pad:${columnPad(first + i, count, units[i]!, slot.units)}` } : {}),
          title: slot.name ?? '',
        },
        slotContent(slot, { ...(isCurrent ? { cursor } : {}), show, rtl, yarnColors, key: (i) => `${k}:${i}` }),
      );
    });
    const word = row.construction === 'round' ? 'Tour' : 'Rang';
    const otherPart = row.partId !== current.partId;
    lines.push(
      h(
        'div',
        { class: `row${k < index ? ' row--done' : ''}${isCurrent ? ' row--cur' : ''}` },
        h(
          'div',
          { class: 'lab fs-lab', title: `${row.partName} · ${row.label}` },
          h('b', { text: `${word} ${row.number}` }),
          h('span', { text: otherPart ? row.partName : `${row.liveAfter} m ${rtl ? '←' : '→'}` }),
        ),
        h('div', { class: `cells-row${fits ? '' : ' cells-row--all'}`, style }, nodes),
      ),
    );
  }

  const chart = h('div', { class: `fs-chart parts chart${physical ? ' chart--physical' : ''}` }, lines);
  // Toucher un carré (doigt, stylet ou souris) y place la position : utile
  // pour rattraper des mailles tricotées sans compter. « Annuler » revient
  // en arrière en cas de toucher involontaire.
  chart.addEventListener('click', (event) => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>('[data-k]');
    if (!cell) return;
    const [k, first] = cell.dataset['k']!.split(':').map(Number) as [number, number];
    const target = built[k]?.row;
    const stitch = cell.dataset['i'] !== undefined ? Number(cell.dataset['i']) : first;
    const project = state.project;
    if (!target || !project || Number.isNaN(stitch)) return;
    const before = { ...project.position };
    if (before.partId === target.partId && before.row === target.number && before.stitch === stitch) return;
    setPosition({ partId: target.partId, row: target.number, stitch });
    const word = target.construction === 'round' ? 'Tour' : 'Rang';
    toast(`${word} ${target.number} · maille ${stitch + 1}`, 'info', {
      label: 'Annuler',
      run: () => setPosition(before),
    });
  });
  return chart;
}

/** Mini-carte du tour : largeur proportionnelle au nombre de mailles. */
function minimap(row: ExpandedRow, cursor: number): HTMLElement {
  const node = h('div', { class: 'fs-map', attrs: { role: 'img', 'aria-label': 'Avancement du tour' } });
  for (const section of row.sections) {
    const done = cursor >= section.firstIndex + section.stitchCount;
    const inside = !done && cursor >= section.firstIndex;
    const fill = inside ? ((cursor - section.firstIndex) / section.stitchCount) * 100 : done ? 100 : 0;
    node.appendChild(
      h(
        'div',
        {
          class: `fs-seg${inside ? ' fs-seg--current' : ''}`,
          style: `flex-grow:${section.stitchCount}`,
          title: `${section.name ?? 'Section'} · ${section.stitchCount} m`,
        },
        h('div', { class: 'fs-seg-fill', style: `width:${fill}%` }),
      ),
    );
  }
  return node;
}

function counters(row: ExpandedRow): HTMLElement {
  const project = state.project!;
  const due = new Set(dueCounters(project, row).map((c) => c.id));
  const node = h('div', { class: 'fs-counters' });

  for (const counter of project.counters) {
    const value = h('b', { text: String(counter.value) });
    node.appendChild(
      h(
        'div',
        { class: `chip${due.has(counter.id) ? ' chip--due' : ''}`, title: counter.every ? `Rappel tous les ${counter.every} rangs` : '' },
        h('span', { text: counter.label }),
        h('button', {
          class: 'chip-btn',
          text: '−',
          attrs: { 'aria-label': `Diminuer ${counter.label}` },
          on: {
            click: () => {
              counter.value--;
              value.textContent = String(counter.value);
              touchProject();
            },
          },
        }),
        value,
        h('button', {
          class: 'chip-btn',
          text: '+',
          attrs: { 'aria-label': `Augmenter ${counter.label}` },
          on: {
            click: () => {
              counter.value++;
              value.textContent = String(counter.value);
              touchProject();
            },
          },
        }),
        h('button', {
          class: 'chip-btn chip-del',
          text: '×',
          title: `Supprimer le compteur « ${counter.label} »`,
          attrs: { 'aria-label': `Supprimer le compteur ${counter.label}` },
          on: {
            click: () => {
              if (!confirm(`Supprimer le compteur « ${counter.label} » (valeur ${counter.value}) ?`)) return;
              project.counters = project.counters.filter((c) => c.id !== counter.id);
              touchProject();
              render(document.querySelector('#view')!);
            },
          },
        }),
      ),
    );
  }

  node.appendChild(
    h('button', {
      class: 'chip chip--add',
      text: '+ compteur',
      on: {
        click: () => {
          const label = prompt('Nom du compteur (ex. « Diminutions ») :');
          if (!label) return;
          const every = Number(prompt('Rappel tous les combien de rangs ? (0 = aucun rappel)', '0') ?? 0);
          project.counters.push({
            id: randomId(),
            label,
            value: 0,
            ...(every > 0 ? { every, fromRow: row.number } : {}),
          });
          touchProject();
          render(document.querySelector('#view')!);
        },
      },
    }),
  );
  return node;
}

export function render(container: HTMLElement): void {
  bindKeys();
  clear(container);
  const { expanded, project } = state;

  if (!expanded || !project) {
    container.appendChild(
      h('div', { class: 'empty' }, h('p', { text: 'Ouvrez un modèle pour commencer à tricoter.' })),
    );
    return;
  }

  const info = positionInfo(expanded, project.position);
  if (!info) {
    container.appendChild(h('div', { class: 'empty' }, h('p', { text: 'Position inconnue dans ce modèle.' })));
    return;
  }

  const row = info.row;
  const cursor = project.position.stitch;
  const part = expanded.parts.find((p) => p.id === row.partId)!;
  const ranges = groupRows(part.rows);
  const range = ranges.find((r) => r.from <= row.number && row.number <= r.to);
  const rows = rowWindow(expanded, project.position, 2, 2);
  const notes = project.notes.filter((n) => n.partId === row.partId && n.row === row.number);

  // --- en-tête : où suis-je ? ---------------------------------------------
  container.appendChild(
    h(
      'header',
      { class: 'fs-head' },
      h(
        'div',
        { class: 'fs-head-top' },
        h('span', { class: 'fs-part', text: part.name }),
        h('button', {
          class: 'btn btn--ghost wake-btn',
          on: { click: () => void toggleWakeLock() },
        }),
      ),
      info.finished
        ? h('h2', { class: 'fs-pos', text: 'Ouvrage terminé' })
        : h('h2', { class: 'fs-pos' }, `${row.label} · `, h('b', { text: `Maille ${cursor + 1} / ${row.stitchCount}` })),
      h('div', {
        class: 'fs-sub',
        text: [
          info.section?.name &&
            `${info.section.name} · maille ${cursor - info.section.firstIndex + 1} sur ${info.section.stitchCount}`,
          range && range.times > 1 && `${range.times} rangs identiques (nº ${row.number - range.from + 1})`,
          `${row.liveAfter} m après ce rang`,
        ]
          .filter(Boolean)
          .join(' · '),
      }),
    ),
  );

  paintWake();

  // --- contrôle visuel (zone défilante) -----------------------------------
  const scroll = h('div', { class: 'fs-scroll' });
  scroll.appendChild(grid(rows, row, cursor));
  if (row.note) scroll.appendChild(h('p', { class: 'fs-note', text: row.note }));
  for (const note of notes) {
    scroll.appendChild(h('p', { class: 'fs-note fs-note--mine', text: `✎ ${note.text}` }));
  }
  scroll.appendChild(counters(row));
  container.appendChild(scroll);

  // --- bas d'écran : toujours visible, à portée du pouce ------------------
  const bottom = h('div', { class: 'fs-bottom' });
  bottom.appendChild(
    h(
      'div',
      { class: 'fs-maprow' },
      minimap(row, cursor),
      h('span', { class: 'fs-progress', text: `${Math.round(info.progress * 100)} %` }),
    ),
  );
  bottom.appendChild(
    h(
      'div',
      { class: 'fs-now' },
      h('p', { class: 'fs-instruction', text: info.instruction }),
      info.next ? h('p', { class: 'fs-next', text: `Ensuite : ${info.next}` }) : null,
    ),
  );

  // --- commandes ----------------------------------------------------------
  const steps: { id: Step; label: string }[] = [
    { id: 'stitch', label: 'Maille' },
    { id: 'group', label: 'Groupe' },
    { id: 'row', label: part.construction === 'round' ? 'Tour' : 'Rang' },
  ];
  const word = part.construction === 'round' ? 'tour' : 'rang';

  bottom.appendChild(
    h(
      'div',
      { class: 'fs-controls' },
      h(
        'div',
        { class: 'fs-steps', attrs: { role: 'group', 'aria-label': 'Pas de déplacement' } },
        steps.map((item) =>
          h('button', {
            class: `fs-step${state.step === item.id ? ' fs-step--on' : ''}`,
            text: item.label,
            attrs: { 'aria-pressed': state.step === item.id ? 'true' : 'false' },
            on: { click: () => setStep(item.id) },
          }),
        ),
      ),
      h(
        'div',
        { class: 'fs-tools' },
        h(
          'button',
          {
            class: 'fs-tool',
            title: `Ajouter une note sur ce ${word}`,
            attrs: { 'aria-label': `Ajouter une note sur ce ${word}` },
            on: {
              click: () => {
                const text = prompt(`Note pour ${row.label} :`);
                if (!text) return;
                project.notes.push({
                  id: randomId(),
                  partId: row.partId,
                  row: row.number,
                  text,
                  created: new Date().toISOString(),
                });
                touchProject();
                render(container);
              },
            },
          },
          icon('pencil'),
        ),
        h(
          'button',
          {
            class: 'fs-tool',
            title: 'Voir la position sur le diagramme',
            attrs: { 'aria-label': 'Voir la position sur le diagramme' },
            on: { click: () => (location.hash = '#/diagramme') },
          },
          icon('grid'),
        ),
      ),
      h(
        'div',
        { class: 'fs-buttons' },
        h('button', {
          class: 'fs-minus',
          text: '−1',
          attrs: { 'aria-label': 'Reculer' },
          on: { click: () => step(-1) },
        }),
        h('button', {
          class: 'fs-plus',
          text: '+1',
          attrs: { 'aria-label': 'Avancer' },
          on: { click: () => step(1) },
        }),
      ),
    ),
  );
  container.appendChild(bottom);

  // Le tour en cours toujours en vue : l'écran est redessiné à chaque +1, et
  // la zone défilante repartirait sinon en haut, sur les tours à venir, en
  // laissant le tour en cours caché sous les commandes.
  // Puis la maille en cours au milieu de la carte, même sur un rang très large.
  requestAnimationFrame(() => {
    const curRow = scroll.querySelector<HTMLElement>('.row--cur');
    if (curRow) {
      const r = curRow.getBoundingClientRect();
      const box = scroll.getBoundingClientRect();
      // Centré si la place le permet ; sinon le tour en cours en haut de la zone.
      const offset = box.height > r.height * 3 ? (box.height - r.height) / 2 : 8;
      scroll.scrollTop += r.top - box.top - offset;
    }
    const chart = container.querySelector<HTMLElement>('.fs-chart');
    const cur = chart?.querySelector<HTMLElement>('.row--cur .c.cur');
    if (!chart || !cur) return;
    const c = cur.getBoundingClientRect();
    const box = chart.getBoundingClientRect();
    chart.scrollLeft += c.left - box.left - box.width / 2 + 35;

    if (info.finished) return;
    const tip = currentTip(row, cursor);
    if (!tip) return;
    container.appendChild(tip);
    const place = (): void => {
      if (tip.isConnected) placeTip(tip, cur, chart, scroll);
    };
    place();
    chart.addEventListener('scroll', place, { passive: true });
    scroll.addEventListener('scroll', place, { passive: true });
    window.addEventListener('resize', place, { passive: true, once: true });
  });
}
