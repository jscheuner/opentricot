/** Copie les ressources statiques (exemples, police) dans `www/`, servi tel quel. */
import { cp, mkdir, readdir } from 'node:fs/promises';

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
