# Le format `.tricot` — version 0.2.0

*Spécification publiée sous licence **CC BY 4.0** : n'importe quel logiciel peut
l'implémenter, librement et sans contrepartie.*

Un fichier `.tricot` décrit un modèle de tricot **de façon sémantique**, pas
comme une mise en page. Le diagramme, les explications rang par rang, le PDF et
le mode suivi maille par maille en sont **tous générés**. Rien n'est saisi deux
fois, et rien ne peut diverger.

## 1. Le conteneur

Un fichier `.tricot` est une **archive ZIP** :

| Entrée | Rôle |
| --- | --- |
| `pattern.json` | le modèle (parties, rangs, mailles). **Obligatoire.** |
| `meta.json` | auteur, licence, fil, aiguilles, mesures. Facultatif. |
| `images/…` | photos, schéma de mesures. Facultatif. |
| `LISEZMOI.txt` | note en clair pour qui ouvre l'archive à la main. Facultatif. |

Les noms d'entrées sont en UTF-8. Une implémentation **doit** ignorer sans
erreur les entrées qu'elle ne connaît pas, et **devrait** les conserver lors
d'un réenregistrement.

Un `pattern.json` nu (hors archive) est un échange valable entre logiciels,
mais ce n'est pas un fichier `.tricot`.

## 2. `pattern.json`

Schéma JSON : [`pattern.schema.json`](pattern.schema.json) (draft 2020-12).

```jsonc
{
  "format": "tricot",
  "schemaVersion": "0.2.0",
  "id": "pull-raglan-demo",          // identifiant stable du modèle
  "title": "Pull raglan de haut en bas",
  "sizes": [{ "id": "s", "label": "S" }, { "id": "xxl", "label": "XXL" }],
  "gauge": { "stitches": 22, "rows": 30, "over": 10, "pattern": "jersey" }, // l'un des deux peut manquer
  "variables": { "mEncolure": { "s": 88, "xxl": 104 } },
  "stitches": [ /* types de mailles propres au modèle */ ],
  "motifs": [ /* motifs déclarés une fois : A.1, A.2… */ ],
  "parts": [ /* l'ouvrage, dans l'ordre où on le tricote */ ]
}
```

### 2.1 Hiérarchie

```
pattern
└── part          partie de l'ouvrage (encolure, empiècement, manche…)
    └── rowNode   rang, ou répétition de rangs
        └── section   groupe nommé dans le rang (Devant, Raglan, Torsade A.1)
            └── run       suite de mailles identiques (« 30 m end. »)
                          ou rang d'un motif (« A.1, rang 3 »)
```

Une **partie** (`part`) se tricote `flat` (en allers-retours) ou `round`
(en rond). Sauf indication contraire, elle démarre sur le nombre de mailles
vivantes à la fin de la partie précédente ; `startStitches` ou `startFrom`
permettent de s'en écarter.

Un **rang** (`rowGroup`) porte ses sections, et `repeat` pour les rangs
identiques consécutifs. Une **répétition** (`rowLoop`) répète en bloc une
séquence de rangs ; `var` nomme la variable d'index (0 au premier passage),
ce qui permet d'écrire « augmenter tous les 2 tours, 18 fois ».

### 2.2 Nombres de mailles

Un nombre de mailles s'écrit de trois façons :

```jsonc
"count": 30                                  // constant
"count": { "s": 26, "l": 30, "xxl": 32 }     // par taille (clé "*" = défaut)
"count": { "expr": "dosDepart + 2*t" }       // calculé
```

Les expressions acceptent `+ - * / %`, les parenthèses, le moins unaire et les
fonctions `min max abs round floor ceil mult multup`. Variables disponibles :
celles de `variables`, les variables de boucle, `i` et `n` (boucle courante),
`rep` (répétition du rang), `live` (mailles vivantes avant le rang) et `row`
(numéro du rang). **Aucune autre construction n'est permise** : un fichier
`.tricot` ne doit jamais exécuter de code.

`variables` est résolu dans l'ordre de déclaration ; une variable peut donc
s'appuyer sur les précédentes.

### 2.3 Types de mailles

Chaque maille a un type, décrit par :

| Champ | Rôle |
| --- | --- |
| `consumes` | mailles prises sur le rang précédent |
| `produces` | mailles obtenues sur le rang en cours |
| `heldDelta` | mailles mises en attente (+) ou reprises (−) |
| `width` | largeur en cases du diagramme |
| `symbol`, `abbr`, `label` | diagramme, explications, légende |
| `description` | instruction affichée maille par maille en mode suivi |
| `wrongSide` | la même maille travaillée de l'autre côté (endroit ↔ envers) |

Le **catalogue standard** couvre : endroit, envers, brin arrière, maille
glissée, jeté (y compris le jeté à tricoter par le brin arrière), augmentations
intercalées, augmentation dans la maille, 2 et 3 mailles ensemble, surjets
simple et double centré, mailles montées, rabattues, relevées, mises en attente,
reprises, et la case « pas de maille ».

Un modèle ajoute ses propres types dans `stitches` : torsades, points fantaisie.
Une torsade est **une seule maille** au sens du format (par exemple
`consumes: 4, produces: 4, width: 4`) : en mode suivi, elle correspond à un seul
geste, avec sa propre description.

### 2.4 Sens de lecture et rangs envers

Les sections et les séries sont écrites **dans l'ordre où on les tricote**.
Au rendu : rangs endroit et tours de droite à gauche, rangs envers de gauche à
droite, rang 1 en bas du diagramme. Pour une partie `flat`, le côté alterne
automatiquement à partir de `firstSide` (endroit par défaut) ; `side` sur un
rang force le côté.

Un rang envers est écrit avec **les gestes réels** (« 1 m env. » quand on
tricote une maille envers), mais le diagramme le **dessine vu de l'endroit**,
comme tous les diagrammes publiés : chaque maille y prend le symbole de son
`wrongSide`. Une maille endroit tricotée sur l'envers apparaît donc comme une
maille envers. Les explications et le mode suivi donnent toujours le geste.

Le catalogue standard relie `k` ↔ `p`, `ktbl` ↔ `ptbl` et `k2tog` ↔ `p2tog`.
Une maille sans `wrongSide` (jeté, maille glissée, torsade…) garde son symbole.

### 2.5 Motifs

Un motif (A.1, A.2…) est un petit diagramme déclaré **une seule fois** dans
`motifs`, puis utilisé dans les rangs :

```jsonc
"motifs": [{
  "id": "A1", "name": "A.1",
  "rows": [
    { "runs": [{ "stitch": "c4f" }, { "stitch": "p", "count": 2 }] },
    { "runs": [{ "stitch": "k", "count": 4 }, { "stitch": "p", "count": 2 }] }
  ]
}]
// dans un rang :
{ "name": "Torsade", "runs": [{ "motif": "A1", "row": { "expr": "rep % 2 + 1" }, "count": 4 }] }
```

- Chaque rang du motif est écrit **comme on le tricote sur l'endroit** (de
  droite à gauche sur son diagramme). Utilisé sur un rang envers, il est lu dans
  l'autre sens et chaque maille est remplacée par son `wrongSide` : le même
  motif sert ainsi à plat et en rond.
- `row` (1 = rang du bas) peut être calculé, `count` répète le motif côte à
  côte. Les motifs ne s'imbriquent pas.
- Les rangs d'un motif n'ont pas tous la même largeur : un rang peut consommer
  et produire un nombre différent de mailles (jetés, diminutions). Ce sont les
  rangs de l'ouvrage qui portent la validation des comptes.
- Les explications citent le motif (« A.1, rang 3 ») et le détaillent une fois ;
  le diagramme dessine ses mailles et un mini-diagramme par motif.

### 2.6 Échantillon

`gauge` donne le nombre de mailles et / ou de rangs pour 10 cm (ou `over` cm).
L'un des deux peut manquer, mais pas les deux.

## 3. Validation — la règle non négociable

Pour **chaque taille** et **chaque rang** :

1. `Σ consumes` doit être égal au nombre de mailles vivantes, sauf si le rang
   est marqué `shortRow` (rang raccourci), où `Σ consumes ≤ mailles vivantes` ;
2. les mailles vivantes deviennent `vivantes − Σ consumes + Σ produces` ;
3. une réserve de mailles en attente ne peut jamais devenir négative ;
4. tous les types de mailles et tous les motifs utilisés doivent exister, et
   chaque rang de motif appelé doit exister ;
5. tout nombre de mailles doit être un entier positif.

Un modèle qui viole 1, 3 ou 4 est **invalide** et ne doit pas être publié.
C'est la garantie que les comptes tombent juste — y compris pour les modèles
produits par une IA, qui se trompe souvent dans les comptes.

## 4. `meta.json`

Schéma : [`meta.schema.json`](meta.schema.json). Auteur, licence (Creative
Commons au choix de l'auteur, imprimée sur le PDF), description, fil, aiguilles,
petit matériel, mesures finies par taille, photos, source.

`copiedFrom` (depuis meta 0.2.0) marque une **copie d'un modèle publié** dans une
bibliothèque en ligne : titre et auteur de l'original, adresse de la
bibliothèque et date (`modified`) de la version copiée. Le logiciel l'ajoute
au téléchargement ; il s'en sert pour signaler une nouvelle version de
l'auteur et pour ne pas proposer de republier le travail d'autrui.

## 5. La progression est un fichier séparé

Un fichier `.tricot` **n'est jamais modifié** par le suivi d'un tricot. La
progression (modèle, taille, position, compteurs, notes, photos) vit dans un
**projet** distinct. On peut ainsi tricoter deux fois le même modèle, et un
modèle partagé ou acheté reste intact.

## 6. Versions

`schemaVersion` suit le versionnage sémantique.

- **correctif** : précisions de rédaction, aucun changement de données ;
- **mineur** : ajouts rétrocompatibles ; un lecteur plus ancien doit ignorer ce
  qu'il ne connaît pas ;
- **majeur** : changement incompatible, annoncé et documenté.

Un lecteur qui rencontre une version majeure plus récente que la sienne doit
refuser le fichier plutôt que d'en deviner le sens.
