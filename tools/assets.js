/** Copie les ressources statiques (exemples, police) dans `www/`, servi tel quel. */
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';

const from = new URL('../examples/', import.meta.url);
const to = new URL('../www/exemples/', import.meta.url);

await mkdir(to, { recursive: true });
for (const name of await readdir(from)) {
  if (!name.endsWith('.json')) continue;
  await cp(new URL(name, from), new URL(name, to));
  console.log(`exemples/${name}`);
}

// Police Figtree (SIL OFL 1.1), servie depuis le site : rien n'est chargé
// d'un service tiers et tout reste disponible hors ligne.
const fontFrom = new URL('../node_modules/@fontsource-variable/figtree/', import.meta.url);
const fontTo = new URL('../www/fonts/', import.meta.url);
await mkdir(fontTo, { recursive: true });
for (const name of ['figtree-latin-wght-normal.woff2', 'figtree-latin-ext-wght-normal.woff2']) {
  await cp(new URL(`files/${name}`, fontFrom), new URL(name, fontTo));
  console.log(`fonts/${name}`);
}
await cp(new URL('LICENSE', fontFrom), new URL('OFL.txt', fontTo));

// Schémas JSON publiés à l'adresse annoncée dans leur « $id »
// (https://opentricot.org/schema/pattern-0.1.0.json…).
const schemaTo = new URL('../www/schema/', import.meta.url);
await mkdir(schemaTo, { recursive: true });
for (const name of ['pattern.schema.json', 'meta.schema.json']) {
  const text = await readFile(new URL(`../spec/${name}`, import.meta.url), 'utf8');
  const id = JSON.parse(text).$id ?? '';
  const target = id.split('/').pop();
  if (!id.startsWith('https://opentricot.org/schema/') || !target) throw new Error(`${name} : $id inattendu (${id})`);
  await writeFile(new URL(target, schemaTo), text);
  console.log(`schema/${target}`);
}
