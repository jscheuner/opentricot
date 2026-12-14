/**
 * Éditeur de modèle.
 *
 * Confortable sur ordinateur et tablette ; sur téléphone, il sert surtout
 * aux petites corrections. Toute modification repasse par le moteur : les
 * comptes de mailles sont revérifiés à chaque changement.
 */

import {
  formatReport,
  isRowLoop,
  resolveVariables,
  stitchCatalog,
  type Count,
  type Part,
  type Pattern,
  type RowGroup,
  type RowLoop,
  type RowNode,
  type Section,
  type StitchDef,
} from '../../engine/index.js';
import { afterPaint, h, loader, toast } from '../dom.js';
import { recomputeNow, recomputeQuietly, state } from '../state.js';
import { savePattern } from '../store.js';

/** « 12 », « = 30 + 2*t », « s:26, l:30, xxl:32 ». */
export function formatCount(value: Count | undefined): string {
  if (value === undefined) return '1';
  if (typeof value === 'number') return String(value);
  if ('expr' in value) return `= ${(value as { expr: string }).expr}`;
  return Object.entries(value)
    .map(([size, n]) => `${size}:${n}`)
    .join(', ');
}

export function parseCount(text: string): Count {
  const trimmed = text.trim();
  if (trimmed.startsWith('=')) return { expr: trimmed.slice(1).trim() };
  if (trimmed.includes(':')) {
    const bySize: Record<string, number> = {};
    for (const chunk of trimmed.split(',')) {
      const [size, value] = chunk.split(':');
      if (size && value !== undefined) bySize[size.trim()] = Number(value.trim());
    }
    return bySize;
  }
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : 0;
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleSave(): void {
  const stored = state.stored;
  if (!stored) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void savePattern({ id: stored.id, pattern: stored.pattern, meta: stored.meta, ...(stored.images ? { images: stored.images } : {}) });
  }, 500);
}

/**
 * Changement de structure (ajout, suppression, déplacement) : l'éditeur est
 * redessiné. La pelote s'affiche d'abord, car un grand modèle prend un moment.
 */
function changed(container: HTMLElement): void {
  scheduleSave();
  const cover = h('div', { class: 'editor-busy' }, loader('Mise à jour…'));
  container.append(cover);
  // recomputeNow prévient l'application, qui redessine la vue (une seule fois).
  afterPaint(() => {
    cover.remove();
    recomputeNow();
  });
}

/**
 * Simple valeur modifiée : le champ affiche déjà la nouvelle valeur, on ne
 * met à jour que la vérification, les résumés des parties, les variables et le JSON.
 */
function edited(container: HTMLElement): void {
  scheduleSave();
  recomputeQuietly();
  const pattern = state.stored?.pattern;
  if (!pattern) return;
  container.querySelector('.editor-validation')?.replaceWith(validationBlock());
  container.querySelectorAll<HTMLElement>('summary[data-part]').forEach((summary) => {
    const part = pattern.parts[Number(summary.dataset['part'])];
    if (part) summary.textContent = partSummary(part);
  });
  let values: Record<string, number> = {};
  try {
    values = resolveVariables(pattern.variables, state.size);
  } catch {
    /* signalé par la vérification */
  }
  container.querySelectorAll<HTMLElement>('[data-var]').forEach((span) => {
    const value = values[span.dataset['var']!];
    span.textContent = value === undefined ? '' : `= ${value}`;
  });
  const json = container.querySelector<HTMLTextAreaElement>('textarea.json');
  if (json) json.value = JSON.stringify(pattern, null, 2);
}

function partSummary(part: Part): string {
  const expandedPart = state.expanded?.parts.find((p) => p.id === part.id);
  return `${part.name} — ${part.construction === 'round' ? 'en rond' : 'à plat'}${
    expandedPart ? ` · ${expandedPart.rows.length} rangs · ${expandedPart.startStitches} → ${expandedPart.endStitches} m` : ''
  }`;
}

function validationBlock(): HTMLElement {
  const report = state.report;
  return h(
    'section',
    { class: `editor-validation ${report?.ok ? 'alert alert--ok' : 'alert alert--error'}` },
    h('strong', { text: report?.ok ? 'Comptes de mailles vérifiés' : `${report?.errors.length ?? 0} erreur(s)` }),
    report && !report.ok
      ? h('pre', { class: 'report', text: formatReport(report).split('\n').slice(0, 12).join('\n') })
      : null,
  );
}

function field(label: string, value: string, onChange: (value: string) => void, placeholder = ''): HTMLElement {
  return h(
    'label',
    { class: 'field' },
    h('span', { text: label }),
    h('input', {
      attrs: { type: 'text', value, placeholder },
      on: { change: (event) => onChange((event.target as HTMLInputElement).value) },
    }),
  );
}

function numberField(label: string, value: number | undefined, onChange: (value: number) => void): HTMLElement {
  return h(
    'label',
    { class: 'field field--num' },
    h('span', { text: label }),
    h('input', {
      attrs: { type: 'number', value: value ?? '', min: 0 },
      on: { change: (event) => onChange(Number((event.target as HTMLInputElement).value)) },
    }),
  );
}

function selectField<T extends string>(
  label: string,
  value: T,
  options: { value: T; label: string }[],
  onChange: (value: T) => void,
): HTMLElement {
  return h(
    'label',
    { class: 'field' },
    h('span', { text: label }),
    h(
      'select',
      { on: { change: (event) => onChange((event.target as HTMLSelectElement).value as T) } },
      options.map((option) => h('option', { text: option.label, attrs: { value: option.value, selected: option.value === value } })),
    ),
  );
}

function iconButton(label: string, title: string, onClick: () => void, className = ''): HTMLElement {
  return h('button', { class: `icon-btn ${className}`, text: label, title, attrs: { 'aria-label': title }, on: { click: onClick } });
}

/**
 * Liste des points d'un menu de série : construite une fois par affichage,
 * puis copiée dans un menu seulement quand on l'ouvre. Un grand modèle a des
 * milliers de séries : y mettre toute la liste d'avance rendait l'éditeur
 * très lent à s'ouvrir.
 */
let optionsTemplate: { catalog: Map<string, StitchDef>; fragment: DocumentFragment } | undefined;

function fillStitchSelect(select: HTMLSelectElement, catalog: Map<string, StitchDef>, value: string): void {
  if (select.dataset['full']) return;
  if (optionsTemplate?.catalog !== catalog) {
    const fragment = document.createDocumentFragment();
    fragment.append(...stitchOptions(catalog));
    optionsTemplate = { catalog, fragment };
  }
  select.replaceChildren(optionsTemplate.fragment.cloneNode(true));
  select.value = value;
  select.dataset['full'] = '1';
}

function stitchOptions(catalog: Map<string, StitchDef>): HTMLElement[] {
  const groups: Record<string, string> = {
    base: 'Points de base',
    increase: 'Augmentations',
    decrease: 'Diminutions',
    cable: 'Torsades',
    edge: 'Bords',
    hold: 'Mailles en attente',
    other: 'Autres',
  };
  return Object.entries(groups).map(([category, title]) =>
    h(
      'optgroup',
      { attrs: { label: title } },
      [...catalog.values()]
        .filter((def) => def.category === category)
        .map((def) => h('option', { text: `${def.label} (${def.abbr || def.id})`, attrs: { value: def.id } })),
    ),
  );
}

/** Série qui renvoie à un motif : rang et répétitions modifiables ici, le motif dans le JSON. */
function motifRunRow(section: Section, index: number, container: HTMLElement): HTMLElement {
  const run = section.runs[index]!;
  const name = state.stored?.pattern.motifs?.find((m) => m.id === run.motif)?.name ?? run.motif;
  return h(
    'div',
    { class: 'run run--motif' },
    h('span', { class: 'run-motif', text: `Motif ${name}, rang` }),
    h('input', {
      class: 'run-count',
      attrs: { type: 'text', value: formatCount(run.row ?? 1), title: 'Rang du motif : 3, ou = expression' },
      on: {
        change: (event) => {
          run.row = parseCount((event.target as HTMLInputElement).value);
          edited(container);
        },
      },
    }),
    h('input', {
      class: 'run-count',
      attrs: { type: 'text', value: formatCount(run.count), title: 'Nombre de répétitions du motif' },
      on: {
        change: (event) => {
          run.count = parseCount((event.target as HTMLInputElement).value);
          edited(container);
        },
      },
    }),
    iconButton('✕', 'Supprimer la série', () => {
      section.runs.splice(index, 1);
      if (section.runs.length === 0) section.runs.push({ stitch: 'k', count: 1 });
      changed(container);
    }, 'icon-btn--danger'),
  );
}

function runRow(section: Section, index: number, catalog: Map<string, StitchDef>, container: HTMLElement): HTMLElement {
  const run = section.runs[index]!;
  if (run.motif !== undefined) return motifRunRow(section, index, container);
  const current = run.stitch ?? 'k';
  const def = catalog.get(current);
  // Seulement le point choisi ; la liste complète arrive à l'ouverture du menu.
  const select = h(
    'select',
    {
      class: 'run-stitch',
      on: {
        change: (event) => {
          run.stitch = (event.target as HTMLSelectElement).value;
          edited(container);
        },
      },
    },
    h('option', { text: def ? `${def.label} (${def.abbr || def.id})` : current, attrs: { value: current } }),
  );
  const fill = (): void => fillStitchSelect(select, catalog, current);
  select.addEventListener('pointerdown', fill);
  select.addEventListener('focus', fill);
  select.addEventListener('keydown', fill);

  return h(
    'div',
    { class: 'run' },
    select,
    h('input', {
      class: 'run-count',
      attrs: { type: 'text', value: formatCount(run.count), title: 'Nombre de mailles : 12, = expression, ou s:26, l:30' },
      on: {
        change: (event) => {
          run.count = parseCount((event.target as HTMLInputElement).value);
          edited(container);
        },
      },
    }),
    h('input', {
      class: 'run-note',
      attrs: { type: 'text', value: run.note ?? '', placeholder: 'précision affichée en mode suivi' },
      on: {
        change: (event) => {
          const value = (event.target as HTMLInputElement).value.trim();
          if (value) run.note = value;
          else delete run.note;
          edited(container);
        },
      },
    }),
    iconButton('✕', 'Supprimer la série', () => {
      section.runs.splice(index, 1);
      if (section.runs.length === 0) section.runs.push({ stitch: 'k', count: 1 });
      changed(container);
    }, 'icon-btn--danger'),
  );
}

function sectionBlock(group: RowGroup, index: number, catalog: Map<string, StitchDef>, container: HTMLElement): HTMLElement {
  const section = group.sections[index]!;
  return h(
    'div',
    { class: 'section-block' },
    h(
      'div',
      { class: 'section-head' },
      h('input', {
        class: 'section-name',
        attrs: { type: 'text', value: section.name ?? '', placeholder: 'nom de la section (Devant, Raglan…)' },
        on: {
          change: (event) => {
            const value = (event.target as HTMLInputElement).value.trim();
            if (value) section.name = value;
            else delete section.name;
            edited(container);
          },
        },
      }),
      h('input', {
        class: 'section-repeat',
        attrs: { type: 'text', value: formatCount(section.repeat), title: 'Répétitions de la section' },
        on: {
          change: (event) => {
            section.repeat = parseCount((event.target as HTMLInputElement).value);
            edited(container);
          },
        },
      }),
      iconButton('✕', 'Supprimer la section', () => {
        group.sections.splice(index, 1);
        if (group.sections.length === 0) group.sections.push({ runs: [{ stitch: 'k', count: 1 }] });
        changed(container);
      }, 'icon-btn--danger'),
    ),
    ...section.runs.map((_, runIndex) => runRow(section, runIndex, catalog, container)),
    h('button', {
      class: 'btn btn--small',
      text: '+ série de mailles',
      on: {
        click: () => {
          section.runs.push({ stitch: 'k', count: 1 });
          changed(container);
        },
      },
    }),
  );
}

function rowNodeBlock(
  nodes: RowNode[],
  index: number,
  catalog: Map<string, StitchDef>,
  container: HTMLElement,
  depth: number,
): HTMLElement {
  const node = nodes[index]!;
  const remove = iconButton('✕', 'Supprimer', () => {
    nodes.splice(index, 1);
    changed(container);
  }, 'icon-btn--danger');
  const moveUp = iconButton('↑', 'Monter', () => {
    if (index === 0) return;
    [nodes[index - 1], nodes[index]] = [nodes[index]!, nodes[index - 1]!];
    changed(container);
  });
  const moveDown = iconButton('↓', 'Descendre', () => {
    if (index >= nodes.length - 1) return;
    [nodes[index + 1], nodes[index]] = [nodes[index]!, nodes[index + 1]!];
    changed(container);
  });

  if (isRowLoop(node)) {
    const loop = node as RowLoop;
    return h(
      'div',
      { class: `loop depth-${depth}` },
      h(
        'div',
        { class: 'loop-head' },
        h('span', { class: 'tag', text: 'Répétition' }),
        field('Étiquette', loop.label ?? '', (value) => {
          if (value) loop.label = value;
          else delete loop.label;
          edited(container);
        }),
        field('× fois', formatCount(loop.repeat), (value) => {
          loop.repeat = parseCount(value);
          edited(container);
        }),
        field('Variable', loop.var ?? '', (value) => {
          if (value) loop.var = value;
          else delete loop.var;
          edited(container);
        }, 'ex. t'),
        moveUp,
        moveDown,
        remove,
      ),
      h('div', { class: 'loop-body' },
        ...loop.rows.map((_, childIndex) => rowNodeBlock(loop.rows, childIndex, catalog, container, depth + 1)),
        h('button', { class: 'btn btn--small', text: '+ rang', on: { click: () => { loop.rows.push(blankRow()); changed(container); } } }),
      ),
    );
  }

  const group = node as RowGroup;
  return h(
    'div',
    { class: `rowgroup depth-${depth}` },
    h(
      'div',
      { class: 'rowgroup-head' },
      field('Étiquette', group.label ?? '', (value) => {
        if (value) group.label = value;
        else delete group.label;
        edited(container);
      }),
      field('× rangs', formatCount(group.repeat), (value) => {
        group.repeat = parseCount(value);
        edited(container);
      }),
      selectField('Côté', group.side ?? 'auto', [
        { value: 'auto', label: 'automatique' },
        { value: 'rs', label: 'endroit' },
        { value: 'ws', label: 'envers' },
      ], (value) => {
        if (value === 'auto') delete group.side;
        else group.side = value as 'rs' | 'ws';
        edited(container);
      }),
      h(
        'label',
        { class: 'field field--check' },
        h('input', {
          attrs: { type: 'checkbox', checked: group.shortRow === true },
          on: {
            change: (event) => {
              if ((event.target as HTMLInputElement).checked) group.shortRow = true;
              else delete group.shortRow;
              edited(container);
            },
          },
        }),
        h('span', { text: 'rang raccourci' }),
      ),
      moveUp,
      moveDown,
      remove,
    ),
    field('Note du rang', group.note ?? '', (value) => {
      if (value) group.note = value;
      else delete group.note;
      edited(container);
    }),
    ...group.sections.map((_, sectionIndex) => sectionBlock(group, sectionIndex, catalog, container)),
    h('button', {
      class: 'btn btn--small',
      text: '+ section',
      on: {
        click: () => {
          group.sections.push({ runs: [{ stitch: 'k', count: 1 }] });
          changed(container);
        },
      },
    }),
  );
}

function blankRow(): RowGroup {
  return { sections: [{ runs: [{ stitch: 'k', count: 1 }] }] };
}

/** Parties dépliées : elles le restent quand l'éditeur se redessine après une modification. */
let openParts = { patternId: '', ids: new Set<string>() };

function partBlock(pattern: Pattern, index: number, catalog: Map<string, StitchDef>, container: HTMLElement): HTMLElement {
  const part = pattern.parts[index]!;
  const isOpen = openParts.ids.has(part.id);
  // Les rangs d'une partie ne sont construits que lorsqu'on la déplie.
  const rows = h('div', { class: 'part-rows' });
  let filled = false;
  const fillRows = (): void => {
    if (filled) return;
    filled = true;
    rows.replaceChildren(
      ...part.rows.map((_, rowIndex) => rowNodeBlock(part.rows, rowIndex, catalog, container, 0)),
      h(
        'div',
        { class: 'row-add' },
        h('button', { class: 'btn btn--small', text: '+ rang', on: { click: () => { part.rows.push(blankRow()); changed(container); } } }),
        h('button', {
          class: 'btn btn--small',
          text: '+ répétition de rangs',
          on: {
            click: () => {
              part.rows.push({ repeat: 2, var: 't', rows: [blankRow()] });
              changed(container);
            },
          },
        }),
      ),
    );
  };
  if (isOpen) fillRows();
  const node = h(
    'details',
    {
      class: 'part-edit',
      attrs: { open: isOpen },
      on: {
        toggle: () => {
          if (node.open) {
            openParts.ids.add(part.id);
            if (filled) return;
            // Une grande partie peut prendre un moment : la pelote tourne en attendant.
            rows.replaceChildren(loader('Ouverture de la partie…'));
            afterPaint(fillRows);
          } else openParts.ids.delete(part.id);
        },
      },
    },
    h('summary', { text: partSummary(part), attrs: { 'data-part': String(index) } }),
    h(
      'div',
      { class: 'part-fields' },
      field('Nom', part.name, (value) => {
        part.name = value;
        edited(container);
      }),
      field('Identifiant', part.id, (value) => {
        part.id = value;
        changed(container);
      }),
      selectField('Construction', part.construction, [
        { value: 'flat', label: 'à plat (allers-retours)' },
        { value: 'round', label: 'en rond' },
      ], (value) => {
        part.construction = value as 'flat' | 'round';
        edited(container);
      }),
      field('Mailles de départ', part.startStitches === undefined ? '' : formatCount(part.startStitches), (value) => {
        if (value.trim() === '') delete part.startStitches;
        else part.startStitches = parseCount(value);
        edited(container);
      }, 'vide = suite de la partie précédente'),
      field('Note', part.note ?? '', (value) => {
        if (value) part.note = value;
        else delete part.note;
        edited(container);
      }),
      h(
        'div',
        { class: 'part-tools' },
        iconButton('↑', 'Monter la partie', () => {
          if (index === 0) return;
          [pattern.parts[index - 1], pattern.parts[index]] = [pattern.parts[index]!, pattern.parts[index - 1]!];
          changed(container);
        }),
        iconButton('↓', 'Descendre la partie', () => {
          if (index >= pattern.parts.length - 1) return;
          [pattern.parts[index + 1], pattern.parts[index]] = [pattern.parts[index]!, pattern.parts[index + 1]!];
          changed(container);
        }),
        iconButton('✕', 'Supprimer la partie', () => {
          if (!confirm(`Supprimer la partie « ${part.name} » ?`)) return;
          pattern.parts.splice(index, 1);
          changed(container);
        }, 'icon-btn--danger'),
      ),
    ),
    rows,
  );
  return node;
}

export function render(container: HTMLElement): void {
  const { stored } = state;
  if (!stored) {
    container.replaceChildren(h('div', { class: 'empty' }, h('p', { text: 'Ouvrez ou créez un modèle.' })));
    return;
  }
  const pattern = stored.pattern;
  const catalog = stitchCatalog(pattern.stitches);
  // Nouveau modèle ouvert : seule la première partie est dépliée.
  if (openParts.patternId !== stored.id) {
    openParts = { patternId: stored.id, ids: new Set(pattern.parts[0] ? [pattern.parts[0].id] : []) };
  }

  const meta = h(
    'section',
    { class: 'block' },
    h('h2', { text: 'Le modèle' }),
    h(
      'div',
      { class: 'grid-fields' },
      field('Titre', pattern.title, (value) => {
        pattern.title = value;
        stored.meta.title = value;
        changed(container);
      }),
      field('Auteur', stored.meta.author ?? '', (value) => {
        stored.meta.author = value;
        edited(container);
      }),
      selectField('Licence', stored.meta.license ?? '', [
        { value: '', label: 'non précisée' },
        { value: 'CC-BY-4.0', label: 'CC BY 4.0' },
        { value: 'CC-BY-SA-4.0', label: 'CC BY-SA 4.0' },
        { value: 'CC-BY-NC-4.0', label: 'CC BY-NC 4.0' },
        { value: 'CC-BY-NC-SA-4.0', label: 'CC BY-NC-SA 4.0' },
        { value: 'CC0-1.0', label: 'CC0 (domaine public)' },
      ], (value) => {
        stored.meta.license = value;
        edited(container);
      }),
      field('Fil', stored.meta.yarn ?? '', (value) => {
        stored.meta.yarn = value;
        edited(container);
      }),
      field('Aiguilles', stored.meta.needles ?? '', (value) => {
        stored.meta.needles = value;
        edited(container);
      }),
      numberField('Échantillon : mailles / 10 cm', pattern.gauge?.stitches, (value) => {
        pattern.gauge = { rows: 30, ...pattern.gauge, stitches: value };
        edited(container);
      }),
      numberField('Échantillon : rangs / 10 cm', pattern.gauge?.rows, (value) => {
        pattern.gauge = { stitches: 22, ...pattern.gauge, rows: value };
        edited(container);
      }),
    ),
  );

  const sizes = h(
    'section',
    { class: 'block' },
    h('h2', { text: 'Tailles' }),
    h(
      'div',
      { class: 'chips' },
      ...pattern.sizes.map((size, index) =>
        h(
          'div',
          { class: 'chip' },
          h('input', {
            class: 'chip-input',
            attrs: { type: 'text', value: size.label, size: 6 },
            on: {
              change: (event) => {
                size.label = (event.target as HTMLInputElement).value;
                changed(container);
              },
            },
          }),
          h('code', { text: size.id }),
          pattern.sizes.length > 1
            ? iconButton('✕', `Supprimer la taille ${size.label}`, () => {
                pattern.sizes.splice(index, 1);
                changed(container);
              }, 'icon-btn--danger')
            : null,
        ),
      ),
      h('button', {
        class: 'chip chip--add',
        text: '+ taille',
        on: {
          click: () => {
            const label = prompt('Nom de la taille (ex. « XL ») :');
            if (!label) return;
            const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
            pattern.sizes.push({ id, label });
            changed(container);
          },
        },
      }),
    ),
  );

  let varValues: Record<string, number> = {};
  try {
    varValues = resolveVariables(pattern.variables, state.size);
  } catch {
    /* une variable fautive est déjà signalée par la validation */
  }

  const variables = h(
    'section',
    { class: 'block' },
    h('h2', { text: 'Variables' }),
    h('p', { class: 'muted', text: 'Réutilisables dans les nombres de mailles : « = 2*dosDepart + 8 ». Résolues dans l’ordre d’apparition.' }),
    h(
      'div',
      { class: 'vars' },
      ...Object.entries(pattern.variables ?? {}).map(([name, value]) =>
        h(
          'div',
          { class: 'var' },
          h('code', { text: name }),
          h('input', {
            attrs: { type: 'text', value: formatCount(value) },
            on: {
              change: (event) => {
                pattern.variables![name] = parseCount((event.target as HTMLInputElement).value);
                edited(container);
              },
            },
          }),
          h('span', { class: 'muted', text: varValues[name] === undefined ? '' : `= ${varValues[name]}`, attrs: { 'data-var': name } }),
          iconButton('✕', `Supprimer ${name}`, () => {
            delete pattern.variables![name];
            changed(container);
          }, 'icon-btn--danger'),
        ),
      ),
      h('button', {
        class: 'btn btn--small',
        text: '+ variable',
        on: {
          click: () => {
            const name = prompt('Nom de la variable (sans espace) :');
            if (!name) return;
            pattern.variables = { ...pattern.variables, [name.trim()]: 0 };
            changed(container);
          },
        },
      }),
    ),
  );

  const validation = validationBlock();

  const json = h('textarea', { class: 'json', attrs: { rows: 12, spellcheck: 'false' }, text: JSON.stringify(pattern, null, 2) });

  container.replaceChildren(
    h(
      'header',
      { class: 'doc-head' },
      h('h1', { text: 'Éditeur' }),
      h('p', { class: 'muted', text: 'Chaque modification est revérifiée par le moteur et enregistrée sur cet appareil.' }),
    ),
    validation,
    meta,
    sizes,
    variables,
    h(
      'section',
      { class: 'block' },
      h('h2', { text: 'Parties' }),
      ...pattern.parts.map((_, index) => partBlock(pattern, index, catalog, container)),
      h('button', {
        class: 'btn',
        text: '+ partie',
        on: {
          click: () => {
            const name = prompt('Nom de la partie :', 'Nouvelle partie');
            if (!name) return;
            const part: Part = {
              id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
              name,
              construction: 'round',
              rows: [blankRow()],
            };
            pattern.parts.push(part);
            changed(container);
          },
        },
      }),
    ),
    h(
      'details',
      { class: 'block' },
      h('summary', { text: 'JSON brut (pour les cas que l’éditeur ne couvre pas encore)' }),
      json,
      h('button', {
        class: 'btn',
        text: 'Appliquer le JSON',
        on: {
          click: () => {
            try {
              const parsed = JSON.parse(json.value) as Pattern;
              stored.pattern = parsed;
              changed(container);
              toast('JSON appliqué.');
            } catch (error) {
              toast(`JSON invalide : ${(error as Error).message}`, 'error');
            }
          },
        },
      }),
    ),
  );
}
