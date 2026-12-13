# Backend optionnel : Odoo 20 + module `tricot`

L'application OpenTricot fonctionne **sans ce backend** et sans compte. Ce
dossier sert à développer le module Odoo `tricot` (licence AGPL-3), qui apportera
plus tard la sauvegarde en ligne, la synchronisation des projets et la
bibliothèque. Il faut seulement **Docker**.

## Démarrer en local

```sh
cd odoo
cp .env.exemple .env       # puis mettre de vrais mots de passe
docker compose up -d       # Odoo 20 Community + PostgreSQL 17
```

Odoo répond sur http://localhost:8069 (uniquement depuis la machine) et sert
la base `opentricot` (variable `ODOO_DB` dans `.env` pour en changer).

Première fois : créer la base `opentricot` et installer le module.

```sh
docker compose exec odoo sh -c 'odoo -d opentricot -i tricot --stop-after-init --no-http \
  --db_host=db --db_user=odoo --db_password=$PASSWORD'
```

Le mot de passe de `admin` est alors `admin` : le changer tout de suite
(Préférences) et le noter dans `.env` (`ODOO_PASSWORD`).

## Au quotidien

| Action | Commande |
|---|---|
| Arrêter | `docker compose down` (les données restent) |
| Journaux | `docker compose logs -f odoo` |
| Mettre à jour le module après un changement de modèle | `docker compose exec odoo sh -c 'odoo -d opentricot -u tricot --stop-after-init --no-http --db_host=db --db_user=odoo --db_password=$PASSWORD'` puis `docker compose restart odoo` |
| Tout effacer (bases comprises) | `docker compose down -v` |

Le dossier `addons/` est monté dans le conteneur et Odoo tourne en
`--dev=reload,xml` : les changements Python rechargent le serveur, les vues
XML sont relues directement.

## Le module `tricot`

- `tricot.pattern` : un fichier `.tricot` enregistré en ligne (propriétaire,
  licence Creative Commons, visibilité privé / public / premium prévu,
  étiquettes, modération avant publication).
- `tricot.projet` : la progression d'une personne (même contenu que le projet
  local de l'application : position, compteurs, notes). Le modèle n'est jamais
  modifié par le suivi.
- Droits (`security/ir.access.csv`, nouveau système `ir.access` d'Odoo 20) :
  chacun gère ses modèles et ses projets ; les modèles publics approuvés sont
  lisibles par tous ; le groupe « OpenTricot : modération » voit tout.

## L'espace « Mon compte » : `/my/tricot`

Chaque personne qui se connecte sur le site Odoo avec son compte de
l'application (compte portail) trouve sur « Mon compte » la carte
**« Mes modèles de tricot »** : ses modèles (avec le téléchargement du
`.tricot`) et ses tricots en cours (« Empiècement raglan · tour 14,
maille 53 »). Lecture seule : on modifie dans l'application. Le bouton
« Ouvrir OpenTricot » mène à l'adresse du paramètre système `tricot.app_url`
(https://opentricot.org par défaut ; http://localhost:8137 en local).

## L'API de l'application : `/api/tricot/...`

| Route | Rôle |
|---|---|
| `GET /api/tricot/session` | qui est connecté (`{"user": null}` sinon) |
| `POST /api/tricot/signup` | créer un compte portail gratuit `{name, login, password}` et ouvrir la session |
| `POST /api/tricot/login` | ouvrir la session `{login, password}` |
| `POST /api/tricot/logout` | fermer la session |
| `POST /api/tricot/sync` | envoyer les changements de l'appareil, recevoir ceux du compte |
| `GET /api/tricot/bibliotheque` | modèles publics approuvés (`public`) et, si connecté, ses propres modèles (`mine`, avec l'état de publication) |
| `GET /api/tricot/bibliotheque/<id>/fichier` | le fichier `.tricot` d'un modèle public approuvé, ou d'un de ses modèles |
| `POST /api/tricot/bibliotheque/<id>/publier` | `{publish: true}` : proposer un de ses modèles à la bibliothèque (en attente de modération) ; `{publish: false}` : l'en retirer |

- **Session Odoo** (cookie HttpOnly) : aucune clé API ni mot de passe gardé
  dans le navigateur.
- **CORS** avec `credentials` pour les origines du paramètre système
  `tricot.cors_origins` (par défaut https://opentricot.org et
  http://localhost:8137). En production, l'application et l'API doivent être
  sur le même domaine (`opentricot.org` et `api.opentricot.org`) pour que le
  cookie de session soit envoyé.
- Les requêtes qui modifient quelque chose doivent être en JSON et venir d'une
  origine autorisée (protection CSRF).
- **Synchronisation** : chaque modèle (fichier `.tricot` en base64) ou projet
  (JSON) porte sa date `modified` ; le plus récent gagne. Une suppression est
  une trace datée, gardée ici en archivant l'enregistrement, pour être
  propagée aux autres appareils. La même règle est codée dans le moteur
  (`src/engine/sync.ts`) et dans `models/tricot_sync.py`.
- **Bibliothèque** : un modèle n'est public qu'une fois **approuvé par la
  modération** (groupe « OpenTricot : modération », boutons Approuver /
  Refuser sur la fiche du modèle). L'auteur ne peut pas s'approuver lui-même,
  et un modèle publié puis modifié repasse en attente. Seul l'auteur déclaré
  dans le modèle est affiché, jamais le nom du compte.

## Tests

```sh
# Tests du module (base jetable « tricot_test »)
docker compose exec odoo sh -c 'odoo -d tricot_test -i tricot --test-enable --test-tags /tricot \
  --stop-after-init --http-port=8169 --db_host=db --db_user=odoo --db_password=$PASSWORD'
docker compose exec db dropdb -U odoo tricot_test

# Essai de bout en bout : deux « appareils » synchronisés (Odoo lancé, application sur :8137)
npm run sync-smoke
```

Les tests du module tournent aussi sur GitHub Actions (`.github/workflows/odoo.yml`).
