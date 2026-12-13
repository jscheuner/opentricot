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

Odoo répond sur http://localhost:8069 (uniquement depuis la machine).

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

À venir : routes `/api/tricot/...` pour l'application (session utilisateur,
jamais de clé API dans le JavaScript), CORS, comptes portail.
