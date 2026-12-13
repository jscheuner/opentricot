# OpenTricot

**Logiciel de tricot libre, dans le navigateur** — https://opentricot.org Créer des modèles, les suivre
maille par maille depuis un téléphone, les exporter en PDF et les partager dans
un format ouvert.

> **Le cœur est et restera libre et gratuit** : éditeur, mode suivi, format
> `.tricot` et export PDF. Tout fonctionne **hors ligne, sans compte et sans
> serveur**. Les services payants envisagés plus tard (stockage en ligne étendu,
> IA, modèles premium) ne concerneront que ce qui coûte réellement à faire
> tourner, jamais le cœur.

## Ce qui marche aujourd'hui (version 0.1)

- **Format `.tricot`** : archive ZIP (`pattern.json` + `meta.json` + `images/`),
  avec un [schéma JSON public](spec/pattern.schema.json) et une
  [spécification](spec/format-tricot.md) sous licence CC BY.
- **Moteur** (TypeScript, sans aucune dépendance) : déroulement du modèle par
  taille, **validation des comptes de mailles rang par rang**, génération des
  explications, du diagramme SVG et de la navigation du mode suivi.
- **Mode suivi téléphone** : position « Tour 38 · Maille 53 / 170 », instruction
  en gros caractères, contrôle visuel sur 2 rangs en dessous et 2 au-dessus
  (dessinés comme le diagramme : carrés colorés numérotés, séries résumées),
  mini-carte du tour, sélecteur **Maille / Groupe / Tour**, deux boutons −1 et
  +1 de 72 px, compteurs avec rappels, notes par rang, écran maintenu allumé,
  télécommandes Bluetooth et pédales (vues comme un clavier).
- **Éditeur** : métadonnées, tailles, variables, parties, rangs, répétitions,
  sections et séries de mailles ; revalidation à chaque modification ; sortie de
  secours en JSON brut.
- **Diagramme** : toutes les parties sur une page, en carrés colorés numérotés
  dans l'ordre du tricot (ou en symboles standards). Les rangs identiques sont
  regroupés (×n), les longues séries résumées en 5 carrés + compteur, la
  maille en cours entourée de safran. Survoler ou toucher un carré affiche
  l'instruction ; double-cliquer s'y place.
- **Identité visuelle** reprise du prototype « Suivi des mailles » : bandeau
  anthracite, marqueur safran, police Figtree (SIL OFL) servie localement,
  mode sombre.
- **Export PDF** : page de garde, explications, diagrammes vectoriels et
  légende, via l'impression du navigateur. Aucune bibliothèque PDF.
- **PWA** : installable, fonctionne hors ligne, stockage local (IndexedDB) ;
  la progression est enregistrée **à part** du modèle.
- **Compte facultatif** : synchronisation des modèles et des tricots entre
  appareils (commencer sur la tablette, continuer sur le téléphone) via le
  module Odoo `tricot` (dossier [`odoo/`](odoo/README.md)). Sans compte, rien
  ne change.

Pas encore fait : bibliothèque en ligne, mise en ligne du serveur Odoo
(`api.opentricot.org`), serveur MCP pour l'IA, export Knitout, import de PDF existants,
commande vocale, i18n (l'interface est en français).

## Démarrer

```bash
npm install
npm run dev        # compile puis sert http://localhost:8137
```

Puis ouvrir http://localhost:8137 et charger un exemple depuis l'accueil.

```bash
npm test           # compile et lance les tests du moteur
npm run smoke      # test de fumée de l'interface dans Chromium sans fenêtre
npm run check      # vérification de types seule
```

Le site est **entièrement statique** : le contenu de `www/` après
`npm run build` se déploie tel quel. À chaque envoi sur `main`, une GitHub
Action compile, lance les tests et publie `www/` sur https://opentricot.org
(GitHub Pages). Les schémas JSON y sont servis à l'adresse de leur `$id`,
par exemple https://opentricot.org/schema/pattern-0.2.0.json.

## Organisation du dépôt

```
spec/          spécification du format .tricot et schémas JSON (CC BY)
src/engine/    le moteur : types, validation, déroulement, texte, diagramme, ZIP, règles de synchronisation
src/app/       l'interface : accueil, suivi, explications, diagramme, éditeur
www/           le site statique (HTML, CSS, service worker, icônes)
examples/      modèles d'exemple, utilisés aussi par les tests
test/          tests du moteur (node:test)
tools/         serveur de développement, copie des ressources, tests de fumée
odoo/          backend optionnel : Odoo 20 (Docker) et module tricot (AGPL-3)
```

Règle de travail : **toute fonctionnalité passe d'abord par le schéma `.tricot`
et le moteur**, ensuite par l'interface. Le moteur ne dépend d'aucune interface,
pour être réutilisé plus tard par le serveur MCP et l'export machine.

## Les modèles d'exemple

- `examples/echarpe-torsades.json` — écharpe à plat, torsades, motif sur 8 rangs.
- `examples/pull-raglan.json` — pull raglan de haut en bas, en rond, trois
  tailles calculées, mailles de manche mises en attente puis reprises.

Ce sont des modèles **originaux**, écrits pour la démonstration : ils montrent
le format, ils ne reproduisent aucun modèle publié par un tiers.

## Licences

- Logiciel : **AGPL-3.0-or-later** (voir [LICENSE](LICENSE)) — toute version en
  ligne modifiée doit rester libre.
- Spécification du format `.tricot` : **CC BY 4.0**.
- Modèles de la bibliothèque : licence **Creative Commons** au choix de
  l'auteur, enregistrée dans `meta.json` et imprimée sur le PDF.

## Feuille de route

1. ~~Schéma JSON `.tricot` + moteur~~ ✅
2. ~~Éditeur, mode suivi téléphone, export PDF, hors ligne~~ ✅ (première version)
3. Publication de la spécification et du dépôt
4. Module Odoo `tricot` : comptes portail, sauvegarde et synchronisation ✅ (en local, mise en ligne à faire)
5. Bibliothèque gratuite avec modération
6. IA / MCP, puis export Knitout
7. Abonnements, puis vente par les créateurs
