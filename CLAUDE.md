# OpenTricot — logiciel de tricot libre en ligne

**Nom du projet : OpenTricot** (choisi pour être compris en français et en anglais : « tricot » est connu en anglais comme nom des tissus tricotés, « Open » signale l'open source ; cohérent avec l'extension `.tricot`).
À faire avant publication : vérifier noms de domaine (opentricot.org / .com / .ch), organisation GitHub/Codeberg et marques (Swissreg, EUIPO).

Ce fichier résume les décisions prises lors de la phase de réflexion (décembre 2026).
Il sert de contexte de départ pour Claude Code. Langue du projet et de l'interface : **français** d'abord (i18n prévue).

## Vision

Un logiciel de tricot **dans le navigateur** (HTML / JavaScript, à la manière de minicad.org) pour :

1. **Créer** des modèles de tricot (diagramme + explications).
2. **Suivre** un tricot en cours, surtout **depuis un téléphone**, maille par maille.
3. **Exporter** : fichier `.tricot` (format ouvert) et **PDF** (diagramme + explications).
4. Plus tard : **bibliothèque** de modèles, **IA** (serveur MCP), **abonnements** et **vente** de modèles par les créateurs.

### Principes non négociables

- **100 % open source et gratuit** pour le cœur : éditeur, mode suivi, format `.tricot`, export PDF.
- **Utilisable sans compte et sans Odoo** : tout fonctionne hors ligne dans le navigateur (PWA).
- Le compte (Odoo) est **optionnel** : sauvegarde en ligne, synchronisation entre appareils, bibliothèque.
- Les services payants futurs ne concernent que ce qui coûte réellement à faire tourner (stockage en ligne étendu, IA, modèles premium). Le cœur ne devient jamais payant : l'écrire publiquement dans le README.

## Existant étudié (inspiration)

- **Stitch Fiddle** : référence en ligne (multi-artisanat, cloud, compte obligatoire).
- **Stitchmastery** : bureau, orienté publication (diagramme + texte).
- **KnitCompanion** : lecture / suivi de modèles (y compris PDF importés), pas de création.
- **EnvisioKnit, KnitBird, DesignaKnit** : calculs, mise en forme, tricot machine.
- À reprendre : éditeur en grille + **génération automatique du texte depuis le diagramme**.
- À éviter : compte obligatoire, formats fermés, interface surchargée.

### Formats existants

- **KnitML** (XML, 2007, abandonné) : bonne inspiration (rendu texte/diagramme, mise à la taille, recalcul selon l'échantillon).
- **FOSSASIA knittingpattern** (JSON) : idée clé, une simple grille ne suffit pas (ouvrage qui se sépare, etc.).
- **Knitout (.k)** (Carnegie Mellon) : instructions bas niveau pour machines à tricoter → **export futur**, pas le format principal.

## Le format `.tricot`

- Extension : **`.tricot`** (`.tri` jugé trop court / ambigu).
- Conteneur : **ZIP** contenant :
  - `pattern.json` : le modèle **sémantique**, versionné, décrit par un **schéma JSON public** ;
  - `meta.json` : auteur, licence (Creative Commons), tailles, fil, aiguilles, échantillon ;
  - `images/` : photos, schéma de mesures.
- **Une seule source de vérité** : diagramme, explications rang par rang, PDF et mode suivi sont **générés** depuis `pattern.json`. Rien n'est saisi deux fois.
- Spécification publiée sous licence libre (CC BY) pour que d'autres logiciels l'adoptent.
- **Le schéma JSON est la priorité n° 1** : tout le reste en dépend (PDF, IA, bibliothèque, machines).

### Base de départ du schéma : le prototype « Suivi des mailles »

Un prototype existe déjà (artefact HTML « Suivi des mailles », Evening Secret Sweater, taille XXL, raglan top-down). Sa structure de données sert de **brouillon du schéma** :

- Le modèle est découpé en **parties** (encolure en allers-retours, empiècement en rond, division, dos/devant, côtes, manches, col).
- Chaque **rang/tour** est une suite de **sections** nommées (Devant, Raglan, Torsade A.2, Manche, Torsade A.1, Dos…).
- Chaque **maille a un type** (endroit, envers, raglan, jeté, jeté à tricoter brin arrière / retourné, torsade, mailles montées, relevées, en attente/reprises, diminution, augmentation, rabattre).
- Les **rangs identiques consécutifs sont regroupés** (« Tours 12 à 30 · ×19 »).
- Les **séries de plus de 10 mailles identiques** sont affichées en 5 carrés + compteur.
- Chaque rang porte une **note** (texte du modèle) ; chaque maille a une **description générée** (ex. « Torsade A.1 : glisser 2 m sur l'aiguille à torsades derrière l'ouvrage, puis 1 m endroit »).
- Sens de lecture : rangs endroit et tours de droite à gauche, rangs envers de gauche à droite.
- Le prototype exporte déjà un PDF (jsPDF) et garde la position dans `localStorage`.

Éléments d'un modèle à couvrir dans le schéma : diagramme et symboles standards, légende, abréviations, échantillon, tailles et gradation, fournitures, schéma de mesures, répétitions de motifs, torsades, jacquard (couleurs), tricot à plat ou en rond.

## Architecture

1. **Moteur** (bibliothèque JS/TypeScript pure, sans dépendance à l'interface) : lire, valider, générer (diagramme, texte, PDF). Réutilisé par l'éditeur, le mode suivi, l'export et l'IA.
   - **Validation obligatoire** : les comptes de mailles doivent tomber juste à chaque rang (essentiel aussi pour l'IA, qui se trompe souvent dans les comptes).
2. **Éditeur** (navigateur) : HTML/TS, rendu SVG ou Canvas, PWA hors ligne, stockage IndexedDB, ouverture/enregistrement de `.tricot` sur le disque, PDF généré côté client. Aucun serveur requis. Confortable sur ordinateur/tablette ; sur téléphone, petites corrections seulement.
3. **Mode suivi** (pensé d'abord pour le téléphone, voir plus bas).
4. **Backend optionnel : Odoo** (le porteur du projet maîtrise Odoo).
5. **IA plus tard** : serveur **MCP** exposant des outils (`creer_modele`, `ajouter_rangs`, `valider`, `generer_pdf`…) construits sur le même moteur.
6. **Export machine plus tard** : Knitout (.k).

### La progression est séparée du modèle

Le fichier `.tricot` n'est jamais modifié par le suivi. On enregistre à part un **projet** : modèle + taille choisie + position (partie, rang, maille) + compteurs + notes + photos. On peut ainsi tricoter deux fois le même modèle, et un modèle partagé ou acheté reste intact.

## Mode suivi (téléphone) — décisions de conception

Maquette réalisée (canvas « Maquette mode suivi tricot », écran « Suivi maille par maille »).

- **Position** : « Tour 38 · Maille 53 / 170 », nom de la section en cours (ex. Torsade A.1, maille 1 sur 5).
- **Instruction de la maille en cours** en gros caractères sur fond sombre + la maille suivante (« Ensuite : … »).
- **Contrôle visuel : 2 tours en dessous et 2 tours au-dessus** du tour en cours, colonnes alignées d'un tour à l'autre :
  - tours faits estompés, tour en cours sur bande jaune, maille en cours entourée ;
  - tour entier dessiné, centré sur la maille en cours et défilant à l’horizontale (la fenêtre de 5 sections cachait le reste du tour) ; en paysage, deux colonnes : diagramme à gauche, commandes à droite ;
  - sections longues résumées en 5 carrés + compteur (« 12 / 20 ») ;
  - lecture dans le sens du tricot (de droite à gauche en rond).
- **Mini-carte du tour** : barre segmentée, largeur proportionnelle au nombre de mailles de chaque section (fait / en cours / à faire).
- **Note du tour** (augmentations, rang du diagramme A.1/A.2…).
- **Sélecteur de pas : Maille | Groupe | Tour**.
- **Deux boutons seulement : −1 et +1**, qui suivent le sélecteur :
  - Maille : −1 maille / +1 maille ;
  - Groupe : retour au début du groupe (ou groupe précédent) / groupe suivant ;
  - Tour : −1 tour / +1 tour.
  - Un « groupe » = suite de mailles de même type dans la même section.
  - Le bouton +1 est plus large (le plus utilisé), boutons de 72 px de haut, zone du pouce.
- À prévoir aussi :
  - **écran maintenu allumé** (Wake Lock API) ;
  - plusieurs compteurs simultanés et **rappels** (« diminuer tous les 6 rangs ») ;
  - n'afficher que les chiffres de **la taille choisie** ;
  - mains prises : commande vocale optionnelle, télécommandes Bluetooth / pédales (vues comme un clavier : espace / flèches) ;
  - mode sombre, fort contraste, symboles en plus des couleurs (daltonisme) ;
  - notes et photos par rang ;
  - sauvegarde automatique locale ; synchronisation via le compte Odoo (commencer sur tablette, continuer sur téléphone).
- Idée pour plus tard : **importer un PDF existant** et y poser une règle surlignée + compteurs (comme KnitCompanion).

## Odoo (backend optionnel)

- **Odoo Community** (libre) pour rester 100 % open source ; module maison **`tricot`** publié sous licence libre.
- **Auto-hébergé ou Odoo.sh**, pas Odoo Online (l'API externe y est réservée aux forfaits Custom).
- API : **JSON-2** (Odoo 19+) pour les échanges serveur à serveur (MCP, scripts) ; XML-RPC / JSON-RPC sont dépréciés.
- Pour le navigateur : **routes HTTP propres au module** (`/api/tricot/...`) avec session utilisateur. **Jamais de clé API dans le JavaScript.**
- Front statique sur son domaine, Odoo sur `api.<domaine>` → configurer **CORS**.
- Comptes = **utilisateurs portail** Odoo (gratuits, compatibles plus tard avec vente/abonnements).
- Modèles de données du module :
  - `tricot.pattern` : fichier `.tricot`, auteur, licence CC, **visibilité** (privé / public / *premium* prévu mais inutilisé au départ), tags, photos ;
  - `tricot.projet` : progression d'un utilisateur (modèle, taille, position, compteurs, notes, photos) ;
  - collections ; **modération** avant publication dans la bibliothèque.
- **Abonnements (plus tard)** : l'app Subscriptions native est Enterprise only → utiliser **OCA `subscription_oca`** (AGPL-3) sur Community.
- **Vente par les créateurs (plus tard)** : module marketplace tiers (ex. Webkul, ou une version « lite » pour Odoo 19) avec commission globale ou par vendeur ; paiements et versements via **Stripe Connect** (plateforme en Suisse, vendeurs CH/EEE/UK/US/CA ; TWINT disponible). **TVA UE** : la plateforme peut être considérée comme fournisseur des services numériques → consulter une fiduciaire avant d'ouvrir la vente. PDF vendus marqués au nom de l'acheteur.

## Licences

- Logiciel : **AGPL** (préférée, pour que toute version en ligne modifiée reste libre) ; MIT envisagée si on vise l'adoption maximale.
- Spécification du format `.tricot` : **CC BY**.
- Modèles de la bibliothèque : licence **Creative Commons** au choix de l'auteur (CC BY, BY-SA, BY-NC…), stockée dans `meta.json` et imprimée sur le PDF.

## Hébergement

- Front : site statique (GitHub Pages, Codeberg Pages ou Netlify).
- Odoo : auto-hébergé ou Odoo.sh.

## Feuille de route

1. **Schéma JSON `.tricot`** + moteur (validation, génération texte/diagramme) — en partant de la structure du prototype « Suivi des mailles ».
2. **Éditeur** + **mode suivi téléphone** + **export PDF**, sans compte, hors ligne (PWA).
3. Publication de la **spécification** et du dépôt open source.
4. **Module Odoo `tricot`** : comptes portail, sauvegarde et synchronisation des projets.
5. **Bibliothèque gratuite** avec modération.
6. **IA / MCP** (premier service candidat à un abonnement) + export **Knitout**.
7. **Abonnements**, puis **vente** par les créateurs avec commission.

## Consignes pour Claude Code

- Interface et textes en français ; code et noms techniques en anglais acceptés.
- Ne jamais rendre le cœur (éditeur, suivi, format, PDF) dépendant d'Odoo ou d'un compte.
- Toute nouvelle fonctionnalité passe d'abord par le schéma `.tricot` et le moteur, puis par l'interface.
- Mobile d'abord pour le mode suivi : cibles tactiles ≥ 44 px, utilisable d'une main.
