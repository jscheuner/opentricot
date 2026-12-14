/**
 * Tests du moteur. Ils portent sur le code réellement livré au navigateur
 * (www/js), d'où un `npm run build` avant `npm test`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const T = await import('../www/js/engine/index.js');

const echarpe = JSON.parse(await readFile(new URL('../examples/echarpe-torsades.json', import.meta.url), 'utf8'));
const pull = JSON.parse(await readFile(new URL('../examples/pull-raglan.json', import.meta.url), 'utf8'));

test('expressions : arithmétique, fonctions et erreurs', () => {
  assert.equal(T.evalExpr('2 + 3 * 4'), 14);
  assert.equal(T.evalExpr('(2 + 3) * 4'), 20);
  assert.equal(T.evalExpr('-4 + 10'), 6);
  assert.equal(T.evalExpr('mult(37, 4)'), 36);
  assert.equal(T.evalExpr('multup(37, 4)'), 40);
  assert.equal(T.evalExpr('dos + 2*t', { dos: 30, t: 5 }), 40);
  assert.throws(() => T.evalExpr('inconnue + 1'), T.ExprError);
  assert.throws(() => T.evalExpr('2 +'), T.ExprError);
  assert.throws(() => T.evalExpr('alert(1)'), T.ExprError);
});

test('nombres de mailles par taille', () => {
  assert.equal(T.resolveCount(12, 'xxl'), 12);
  assert.equal(T.resolveCount({ s: 88, xxl: 104 }, 'xxl'), 104);
  assert.equal(T.resolveCount({ '*': 88, xxl: 104 }, 'l'), 88);
  assert.equal(T.resolveCount({ expr: 'a*2' }, 'l', { a: 21 }), 42);
  assert.throws(() => T.resolveCount({ s: 88 }, 'xxl'), T.ExprError);
});

test('les variables du modèle se résolvent dans l’ordre déclaré', () => {
  const scope = T.resolveVariables(
    { a: { s: 10, l: 20 }, b: { expr: 'a * 2' }, c: { expr: 'a + b' } },
    'l',
  );
  assert.deepEqual(scope, { a: 20, b: 40, c: 60 });
});

test('les modèles d’exemple sont valides pour toutes les tailles', () => {
  for (const pattern of [echarpe, pull]) {
    const report = T.validatePattern(pattern);
    assert.equal(report.ok, true, T.formatReport(report));
    assert.equal(report.errors.length, 0);
  }
});

test('un compte de mailles faux est signalé avec le rang en cause', () => {
  const pattern = structuredClone(echarpe);
  // Le corps attend 32 mailles : on en retire une au premier rang.
  pattern.parts[1].rows[0].rows[0].sections[0].runs[0].count = 2;
  const report = T.validatePattern(pattern);
  assert.equal(report.ok, false);
  const issue = report.errors[0];
  assert.match(issue.message, /31 maille\(s\) utilisée\(s\) pour 32 maille\(s\) disponible\(s\)/);
  assert.equal(issue.partId, 'corps');
  assert.equal(issue.rowNumber, 1);
});

test('un type de maille inconnu est refusé', () => {
  const pattern = structuredClone(echarpe);
  pattern.parts[0].rows[0].sections[0].runs[0].stitch = 'point-inventé';
  const report = T.validatePattern(pattern);
  assert.equal(report.ok, false);
  assert.match(T.formatReport(report), /point-inventé/);
});

test('déroulement du raglan : comptes attendus en XXL', () => {
  const e = T.expandPattern(pull, 'xxl');
  assert.equal(e.issues.length, 0);
  const byId = Object.fromEntries(e.parts.map((p) => [p.id, p]));
  assert.equal(byId.montage.endStitches, 104);
  assert.equal(byId.empiecement.endStitches, 248);
  assert.equal(byId.division.endStitches, 156);
  // Les mailles mises en attente pour les manches sont toutes reprises.
  assert.deepEqual(e.held, { 'manche-gauche': 0, 'manche-droite': 0 });
  // 2 tours de mise en place + 2 × 18 tours d'augmentation.
  assert.equal(byId.empiecement.rows.length, 38);
});

test('les rangs à plat alternent endroit et envers', () => {
  const e = T.expandPattern(echarpe, 'unique');
  const corps = e.parts.find((p) => p.id === 'corps');
  assert.deepEqual(
    corps.rows.slice(0, 6).map((r) => r.side),
    ['rs', 'ws', 'rs', 'ws', 'rs', 'ws'],
  );
  assert.equal(corps.rows.length, 8 * 12);
});

test('les rangs identiques consécutifs sont regroupés', () => {
  const e = T.expandPattern(pull, 'xxl');
  const corps = e.parts.find((p) => p.id === 'corps');
  const ranges = T.groupRows(corps.rows);
  assert.equal(T.rangeLabel(ranges[0], 'round'), 'Tours 1 à 62 (×62)');
  assert.equal(ranges[0].times, 62);
  assert.equal(T.rangeLabel(ranges[2], 'round'), 'Rabattage');
});

test('explications : abréviations et pluriels', () => {
  const e = T.expandPattern(pull, 'xxl');
  const manche = e.parts.find((p) => p.id === 'manche-gauche');
  const text = T.rowText(manche.rows[1]);
  assert.match(text, /2 m ens\. end\./);
  assert.doesNotMatch(text, /1 2 m ens/);
  assert.match(T.rowText(manche.rows[0]), /8 m relevées/);
  assert.match(T.rowText(e.parts[0].rows[0]), /104 m montées/);
});

test('mode suivi : position, instruction et maille suivante', () => {
  const e = T.expandPattern(pull, 'xxl');
  const info = T.positionInfo(e, { partId: 'empiecement', row: 3, stitch: 32 });
  assert.equal(info.row.label, 'Tour 3');
  assert.equal(info.section.name, 'Raglan');
  assert.equal(info.run.stitchId, 'yo');
  assert.match(info.instruction, /Raglan : 1 jeté/);
  assert.match(info.next, /l’endroit/);
  assert.equal(info.finished, false);
});

test('mode suivi : −1 et +1 franchissent les rangs et les parties', () => {
  const e = T.expandPattern(echarpe, 'unique');
  const start = { partId: 'montage', row: 1, stitch: 31 };
  const next = T.move(e, start, 'stitch', 1);
  assert.deepEqual(next, { partId: 'corps', row: 1, stitch: 0 });
  const back = T.move(e, next, 'stitch', -1);
  assert.deepEqual(back, start);
  // On ne sort jamais de l'ouvrage.
  assert.deepEqual(T.move(e, start, 'stitch', -999), { partId: 'montage', row: 1, stitch: 0 });
});

test('mode suivi : le pas « groupe » suit les séries de mailles', () => {
  const e = T.expandPattern(echarpe, 'unique');
  // Rang 1 du corps : 3 m lisière, puis 2 m env., puis la torsade.
  const inside = { partId: 'corps', row: 1, stitch: 1 };
  assert.deepEqual(T.move(e, inside, 'group', -1), { partId: 'corps', row: 1, stitch: 0 });
  assert.deepEqual(T.move(e, inside, 'group', 1), { partId: 'corps', row: 1, stitch: 3 });
  const atStart = { partId: 'corps', row: 1, stitch: 3 };
  assert.deepEqual(T.move(e, atStart, 'group', -1), { partId: 'corps', row: 1, stitch: 0 });
});

test('mode suivi : le pas « tour » revient en début de rang', () => {
  const e = T.expandPattern(echarpe, 'unique');
  const pos = { partId: 'corps', row: 4, stitch: 10 };
  assert.deepEqual(T.move(e, pos, 'row', -1), { partId: 'corps', row: 3, stitch: 0 });
  assert.deepEqual(T.move(e, pos, 'row', 1), { partId: 'corps', row: 5, stitch: 0 });
});

test('mode suivi : fenêtre de 2 rangs au-dessus et en dessous', () => {
  const e = T.expandPattern(echarpe, 'unique');
  const window = T.rowWindow(e, { partId: 'corps', row: 5, stitch: 0 });
  assert.deepEqual(window.map((r) => r.number), [3, 4, 5, 6, 7]);
});

test('rappels de compteurs tous les n rangs', () => {
  const e = T.expandPattern(pull, 'xxl');
  const project = T.newProject(e);
  project.counters.push({ id: 'c1', label: 'Diminution', value: 0, every: 6, fromRow: 2 });
  const manche = e.parts.find((p) => p.id === 'manche-gauche');
  assert.equal(T.dueCounters(project, manche.rows[1]).length, 1);
  assert.equal(T.dueCounters(project, manche.rows[2]).length, 0);
  assert.equal(T.dueCounters(project, manche.rows[7]).length, 1);
});

test('diagramme : largeur, sens de lecture et symboles', () => {
  const e = T.expandPattern(echarpe, 'unique');
  const corps = e.parts.find((p) => p.id === 'corps');
  const chart = T.buildChart(corps, { fromRow: 1, toRow: 8 });
  assert.equal(chart.width, 32);
  assert.equal(chart.height, 8);
  // Rang endroit : la première maille tricotée est à droite.
  const rs = chart.rows[0];
  assert.equal(rs.row.side, 'rs');
  assert.equal(rs.cells[0].x, 31);
  // Rang envers : la première maille tricotée est à gauche.
  const ws = chart.rows[1];
  assert.equal(ws.row.side, 'ws');
  assert.equal(ws.cells[0].x, 0);
  // La torsade occupe 4 cases.
  const cable = rs.cells.find((c) => c.def.id === 'c4f');
  assert.equal(cable.w, 4);
  const svg = T.chartToSvg(chart, { highlightRow: 1, highlightStitch: 0 });
  assert.match(svg, /<svg/);
  assert.match(svg, /current-stitch/);
  assert.match(svg, /T4G/);
});

test('diagramme compact : rangs regroupés, séries résumées, colonnes alignées', () => {
  const e = T.expandPattern(pull, 'xxl');
  const corps = T.buildCompactChart(e.parts.find((p) => p.id === 'corps'));
  // 62 tours de jersey identiques : une seule ligne « ×62 ».
  const jersey = corps.rows[0];
  assert.equal(jersey.times, 62);
  assert.equal(jersey.label, 'Tours 1 à 62');
  // 156 mailles de jersey, puis de côtes 2/2 : 5 cases et un compteur.
  const [item] = jersey.slots[0].items;
  assert.equal(item.kind, 'group');
  assert.equal(item.count, 156);
  assert.equal(item.units, T.COMPACT_SAMPLES);
  const cotes = corps.rows[1];
  assert.equal(cotes.slots[0].repeats > 1, true, 'les répétitions de côtes sont fusionnées');
  assert.equal(cotes.slots[0].items.length, 1);

  // Empiècement : les 8 sections (raglans, manches, dos, devant) en colonnes.
  const emp = T.buildCompactChart(e.parts.find((p) => p.id === 'empiecement'));
  assert.equal(emp.columns.length, 8);
  const aug = emp.rows.find((r) => !r.spansAll);
  aug.slots.forEach((slot, i) => assert.ok(slot.units <= emp.columns[i].units));
  // En rond, on lit de droite à gauche : la 1re maille est la dernière case à droite.
  const lastSlot = aug.slots[aug.slots.length - 1];
  const lastItem = lastSlot.items[lastSlot.items.length - 1];
  assert.equal(lastItem.kind === 'group' ? lastItem.first : lastItem.index, 0);
});

test('diagramme compact : à plat, torsades et SVG', () => {
  const e = T.expandPattern(echarpe, 'unique');
  const chart = T.buildCompactChart(e.parts.find((p) => p.id === 'corps'));
  const rs = chart.rows.find((r) => r.row.side === 'rs');
  const ws = chart.rows.find((r) => r.row.side === 'ws');
  const first = (row, end) => {
    const slot = end ? row.slots[row.slots.length - 1] : row.slots[0];
    const item = end ? slot.items[slot.items.length - 1] : slot.items[0];
    return item.kind === 'group' ? item.first : item.index;
  };
  assert.equal(first(rs, true), 0, 'rang endroit : 1re maille à droite');
  assert.equal(first(ws, false), 0, 'rang envers : 1re maille à gauche');
  const cable = rs.slots.flatMap((s) => s.items).find((i) => i.kind === 'stitch' && i.def.id === 'c4f');
  assert.equal(cable.units, 4);
  assert.ok(chart.legend.some((d) => d.id === 'c4f'));

  const svg = T.compactChartToSvg(chart, { highlight: { row: rs.from, stitch: 0 } });
  assert.match(svg, /^<svg/);
  assert.match(svg, /#e3a21a/, 'la maille en cours est entourée de safran');
  assert.match(svg, /#AFA9EC/, 'les torsades ont leur couleur');
});

test('regroupement des rangs : les numéros du modèle priment', () => {
  const row = (number, label) => ({ number, label, side: 'rs', sections: [], shortRow: false });
  const range = { from: 3, to: 7, times: 5, row: row(3, 'Tour 2'), last: row(7, 'Tour 6') };
  assert.equal(T.rangeName(range, 'round'), 'Tours 2 à 6');
  const cotes = { ...range, row: row(3, 'Côtes, tour 2'), last: row(7, 'Côtes, tour 6') };
  assert.equal(T.rangeName(cotes, 'round'), 'Côtes, tours 2 à 6');
  const libre = { ...range, row: row(3, 'Augmentations (tour 3)'), last: row(7, 'Augmentations (tour 7)') };
  assert.equal(T.rangeName(libre, 'round'), 'Tours 3 à 7');
  assert.equal(T.columnPad(0, 3, 10, 4), 6);
  assert.equal(T.columnPad(2, 3, 10, 4), 0);
  assert.equal(T.columnPad(1, 3, 10, 4), 3);
});

/** Petit modèle à plat : 2 rangs de côtes avec un motif « A » de 2 rangs. */
function motifPattern(extra = {}) {
  return {
    format: 'tricot', schemaVersion: '0.2.0', id: 'motif-test', title: 'Test motifs',
    sizes: [{ id: 'u', label: 'Unique' }],
    motifs: [{
      id: 'A', name: 'A.1',
      rows: [
        { runs: [{ stitch: 'k', count: 2 }, { stitch: 'yo' }, { stitch: 'p' }] }, // 3 → 4
        { runs: [{ stitch: 'k', count: 3 }, { stitch: 'p' }] },                    // 4 → 4
      ],
    }],
    parts: [{
      id: 'p', name: 'Pièce', construction: 'flat', startStitches: 5,
      rows: [
        { sections: [{ name: 'Bord', runs: [{ stitch: 'k', count: 2 }] }, { name: 'Torsade', runs: [{ motif: 'A', row: 1 }] }] },
        { sections: [{ name: 'Torsade', runs: [{ motif: 'A', row: 2 }] }, { name: 'Bord', runs: [{ stitch: 'p', count: 2 }] }] },
      ],
    }],
    ...extra,
  };
}

test('motifs : déroulés, lus à l’envers sur un rang envers, comptes vérifiés', () => {
  const pattern = motifPattern();
  const report = T.validatePattern(pattern);
  assert.equal(report.ok, true, T.formatReport(report));
  const e = T.expandPattern(pattern, 'u');
  const [rs, ws] = e.parts[0].rows;
  assert.equal(rs.liveAfter, 6);
  // Rang endroit : le motif tel qu'écrit.
  assert.deepEqual(rs.sections[1].runs.map((r) => r.stitchId), ['k', 'yo', 'p']);
  assert.deepEqual(rs.sections[1].runs[0].motif, { id: 'A', name: 'A.1', row: 1, occurrence: 1 });
  // Rang envers : lu dans l'autre sens, k ↔ p.
  assert.equal(ws.side, 'ws');
  assert.deepEqual(ws.sections[0].runs.map((r) => r.stitchId), ['k', 'p']);
  assert.deepEqual(ws.sections[0].runs.map((r) => r.count), [1, 3]);
  // Texte : le motif est cité, pas détaillé.
  assert.match(T.rowBody(rs), /Torsade : A\.1, rang 1/);
  // Instruction du mode suivi : on sait où on est dans le motif.
  const info = T.positionInfo(e, { partId: 'p', row: 1, stitch: 2 });
  assert.match(info.instruction, /A\.1, rang 1/);
  // Mini-diagramme du motif.
  const motif = T.expandMotif(pattern, 'A', 'u');
  assert.equal(motif.rows.length, 2);
  assert.deepEqual(T.motifText(motif)[0], 'Rang 1 : 2 m end., 1 jeté, 1 m env. (3 → 4 m)');
});

test('motifs : erreurs signalées', () => {
  const unknown = motifPattern();
  unknown.parts[0].rows[0].sections[1].runs = [{ motif: 'Z', row: 1 }];
  assert.match(T.formatReport(T.validatePattern(unknown)), /motif inconnu « Z »/i);
  const badRow = motifPattern();
  badRow.parts[0].rows[0].sections[1].runs = [{ motif: 'A', row: 3 }];
  assert.match(T.formatReport(T.validatePattern(badRow)), /n'a pas de rang 3/);
  const nested = motifPattern();
  nested.motifs[0].rows[0].runs.push({ motif: 'A' });
  assert.equal(T.validatePattern(nested).ok, false);
});

test('rangs envers dessinés vus de l’endroit, gestes inchangés', () => {
  const e = T.expandPattern(motifPattern(), 'u');
  const ws = e.parts[0].rows[1];
  const bord = ws.sections[1].runs[0];
  assert.equal(bord.def.id, 'p', 'le geste reste « envers »');
  assert.equal(bord.look.id, 'k', 'vu de l’endroit : une maille endroit');
  const chart = T.buildCompactChart(e.parts[0]);
  const wsRow = chart.rows.find((r) => r.row.side === 'ws');
  const looks = wsRow.slots.flatMap((sl) => sl.items).map((i) => i.def.id);
  // Gestes du rang envers, de gauche à droite : 1 end., 3 env. (motif), 2 env. (bord).
  // Vus de l'endroit : 1 env., puis 5 end. — comme le rang 2 du motif sur l'endroit.
  assert.deepEqual(looks, ['p', 'k', 'k', 'k', 'k', 'k']);
});

test('échantillon : mailles ou rangs, au moins un', () => {
  assert.equal(T.validatePattern(motifPattern({ gauge: { rows: 28 } })).ok, true);
  assert.equal(T.gaugeText({ rows: 28 }), '28 rangs pour 10 cm');
  assert.equal(T.gaugeText({ stitches: 22, rows: 30, pattern: 'jersey' }), '22 m × 30 rangs pour 10 cm en jersey');
  assert.equal(T.validatePattern(motifPattern({ gauge: { over: 10 } })).ok, false);
});

test('couleurs des mailles : palette, couleur du modèle, texte lisible', () => {
  const cat = T.stitchCatalog();
  assert.deepEqual(T.stitchColors(cat.get('k')), {});
  assert.equal(T.stitchColors(cat.get('p')).tone, 'purl');
  assert.equal(T.stitchColors(cat.get('yo')).fill, '#EF9F27');
  assert.equal(T.stitchColors(cat.get('k2tog')).fill, '#F0997B');
  assert.equal(T.stitchColors(cat.get('hold')).hatch, true);
  assert.equal(T.stitchColors(cat.get('k'), '#1d3557').ink, '#f8f7f4');
  assert.equal(T.inkOn('#ffffff'), '#1d1f23');
});

test('archive ZIP : aller-retour, y compris compressé', async () => {
  const data = new TextEncoder().encode('maille endroit\n'.repeat(500));
  const zip = await T.createZip([
    { name: 'petit.txt', data: new TextEncoder().encode('abc') },
    { name: 'gros.txt', data },
  ]);
  const files = await T.readZip(zip);
  assert.equal(new TextDecoder().decode(files.get('petit.txt')), 'abc');
  assert.deepEqual(files.get('gros.txt'), data);
  assert.ok(zip.length < data.length, 'le contenu répétitif doit être compressé');
});

test('fichier .tricot : aller-retour complet', async () => {
  const meta = { author: 'Test', license: 'CC-BY-SA-4.0', yarn: 'Fil de test' };
  const bytes = await T.writeTricot({ pattern: pull, meta, images: { 'photo.png': new Uint8Array([1, 2, 3]) } });
  const read = await T.readTricot(bytes);
  assert.equal(read.pattern.id, pull.id);
  assert.equal(read.meta.license, 'CC-BY-SA-4.0');
  assert.ok(read.meta.modified);
  assert.deepEqual(read.images['images/photo.png'], new Uint8Array([1, 2, 3]));
  assert.equal(T.validatePattern(read.pattern).ok, true);
});

test('un pattern.json nu est accepté', async () => {
  const bytes = new TextEncoder().encode(JSON.stringify(echarpe));
  const read = await T.readTricotOrJson(bytes);
  assert.equal(read.pattern.title, 'Écharpe aux torsades');
});

test('le modèle vide est valide', () => {
  const report = T.validatePattern(T.emptyPattern());
  assert.equal(report.ok, true, T.formatReport(report));
});

test('un modèle qui demande trop de rangs est tronqué, pas bloquant', () => {
  const pattern = T.emptyPattern();
  pattern.parts[0].rows[1].repeat = 999999;
  const report = T.validatePattern(pattern);
  assert.equal(report.ok, false);
  assert.match(T.formatReport(report), /tronqué/);
});

test('synchronisation : le plus récent gagne', () => {
  assert.equal(T.isNewer('2026-12-13T11:00:00.000Z', '2026-12-13T10:00:00.000Z'), true);
  assert.equal(T.isNewer('2026-12-13T10:00:00.000Z', '2026-12-13T10:00:00.000Z'), false);
  assert.equal(T.isNewer('2026-12-13T12:00:00+01:00', '2026-12-13T10:30:00.000Z'), true, 'fuseaux comparés en temps réel');
  assert.equal(T.isNewer('2026-12-13T10:00:00.000Z', undefined), true);
  assert.equal(T.isNewer(undefined, '2026-12-13T10:00:00.000Z'), false);
});

test('synchronisation : ce que l’appareil envoie', () => {
  const records = [
    { id: 'a', modified: '2026-12-13T09:00:00.000Z' },
    { id: 'b', modified: '2026-12-13T11:00:00.000Z' },
  ];
  const dead = [{ kind: 'project', id: 'c', modified: '2026-12-13T12:00:00.000Z' }];
  assert.deepEqual(T.outgoing(records, dead).map((r) => r.id), ['a', 'b', 'c'], 'sans date : tout');
  assert.deepEqual(T.outgoing(records, dead, '2026-12-13T10:00:00.000Z'), [
    { id: 'b', modified: '2026-12-13T11:00:00.000Z' },
    { id: 'c', modified: '2026-12-13T12:00:00.000Z', deleted: true },
  ]);
});

test('synchronisation : ce que l’appareil fait de ce qu’il reçoit', () => {
  const local = new Map([
    ['vieux', '2026-12-13T09:00:00.000Z'],
    ['recent', '2026-12-13T12:00:00.000Z'],
    ['supprime', '2026-12-13T10:00:00.000Z'],
  ]);
  const deleted = new Set(['supprime']);
  const plan = T.incoming(local, deleted, [
    { id: 'vieux', modified: '2026-12-13T10:00:00.000Z', data: 'v2' },
    { id: 'recent', modified: '2026-12-13T11:00:00.000Z', data: 'ancien' },
    { id: 'nouveau', modified: '2026-12-13T08:00:00.000Z', data: 'n' },
    { id: 'supprime', modified: '2026-12-13T09:00:00.000Z', data: 'ressuscité ?' },
    { id: 'parti', modified: '2026-12-13T08:00:00.000Z', deleted: true },
  ]);
  assert.deepEqual(plan.save.map((s) => s.id), ['vieux', 'nouveau'], 'plus récent ou inconnu : enregistré');
  assert.deepEqual(plan.remove, []);
  const removal = T.incoming(local, deleted, [{ id: 'vieux', modified: '2026-12-13T10:00:00.000Z', deleted: true }]);
  assert.deepEqual(removal.remove, ['vieux'], 'suppression plus récente : appliquée');
  const stale = T.incoming(local, deleted, [{ id: 'recent', modified: '2026-12-13T11:00:00.000Z', deleted: true }]);
  assert.deepEqual(stale.remove, [], 'suppression plus ancienne qu’une modification locale : ignorée');
});

test('explications : le texte du rang découpé autour de la maille en cours', () => {
  for (const model of [echarpe, pull]) {
    for (const size of model.sizes.map((s) => s.id)) {
      const expanded = T.expandPattern(model, size);
      for (const row of expanded.parts.flatMap((p) => p.rows)) {
        const body = T.rowBody(row);
        for (const stitch of [undefined, 0, Math.floor(row.stitchCount / 2), row.stitchCount - 1]) {
          const segments = T.rowSegments(row, stitch);
          assert.equal(segments.map((s) => s.text).join(''), body, `${row.key} : même texte`);
          if (stitch === undefined || row.stitchCount === 0) continue;
          const current = segments.filter((s) => s.state === 'current');
          assert.equal(current.length, 1, `${row.key}, maille ${stitch} : un seul morceau en cours`);
        }
      }
    }
  }
});

test('explications : morceaux faits, en cours, et répétition', () => {
  const expanded = T.expandPattern(echarpe, echarpe.sizes[0].id);
  const row = expanded.parts.flatMap((p) => p.rows).find((r) => r.sections.length > 1 && T.rowBody(r).includes('×'))
    ?? expanded.parts.flatMap((p) => p.rows).find((r) => r.sections.length > 1);
  const last = T.rowSegments(row, row.stitchCount - 1);
  const firstText = last.find((s) => s.text.trim() && s.text !== ' ; ');
  assert.equal(last.at(-1).state === 'current' || last.some((s) => s.state === 'current'), true);
  assert.equal(firstText.state, 'done', 'au bout du rang, le début est fait');
  const start = T.rowSegments(row, 0);
  assert.equal(start.some((s) => s.state === 'done'), false, 'à la première maille, rien n’est fait');
});

test('bibliothèque : nouvelle version de l’auteur pour une copie', () => {
  const copy = { copiedFrom: { modified: '2026-12-13T10:00:00.000Z' } };
  assert.equal(T.hasNewerVersion(copy, '2026-12-13T11:00:00.000Z'), true);
  assert.equal(T.hasNewerVersion(copy, '2026-12-13T10:00:00.000Z'), false);
  assert.equal(T.hasNewerVersion(copy, undefined), false);
  assert.equal(T.hasNewerVersion({}, '2026-12-13T11:00:00.000Z'), false, 'pas une copie : rien à signaler');
});
