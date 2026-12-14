# Mise en production du serveur du compte (api.opentricot.org)

Le site **https://opentricot.org** reste sur GitHub Pages (fichiers statiques).
Le compte facultatif (synchronisation, bibliothèque) est servi par Odoo 20
Community sur un serveur à part, à l'adresse **https://api.opentricot.org**.
L'application appelle cette adresse d'elle-même : rien à régler côté site.

```
navigateur ──► https://opentricot.org      GitHub Pages (application)
           └─► https://api.opentricot.org  box ─► VM « web » : Apache + certbot (https)
                                                   └─► VM odoo-opentricot : Odoo ─► PostgreSQL
```

Le https est fait par le serveur Apache existant (`apache/api.opentricot.org.conf`).
Sans proxy existant, Caddy est fourni : `docker compose --profile caddy up -d`
(avec `ODOO_BIND=127.0.0.1`).

## 1. Serveur

- VM Ubuntu 24.04 (Proxmox), 2 vCPU, 2 à 4 Go de RAM, 30 Go de disque.
- Accès d'administration par **Tailscale** (`tailscale up --ssh`) : aucun
  port SSH ouvert sur Internet.
- Préparation (une fois, en root) : mises à jour automatiques de sécurité,
  Docker (dépôt officiel), fichier d'échange de 2 Go, pare-feu `ufw`
  (SSH, 80, 443, et tout depuis `tailscale0`).

## 2. Réseau

1. **DNS** (chez le registraire d'opentricot.org) : enregistrement **A**
   `api` → IP publique de la ligne du serveur. Les enregistrements de GitHub
   Pages (`@`, `www`) ne changent pas.
2. **Apache** (VM « web », qui reçoit déjà les ports 80 et 443 de la box) :
   copier `apache/api.opentricot.org.conf` dans `/etc/apache2/sites-available/`,
   `a2ensite api.opentricot.org`, recharger, puis
   `certbot --apache -d api.opentricot.org`.
3. **Pare-feu de la VM Odoo** : Odoo (ports 8069, 8072) n'accepte que le
   proxy. Docker publie ses ports hors d'`ufw`, d'où ces règles dans
   `/etc/ufw/after.rules` :

   ```
   *filter
   :DOCKER-USER - [0:0]
   -A DOCKER-USER -i ens18 -p tcp -m conntrack --ctorigdstport 8069 --ctdir ORIGINAL ! -s 192.168.1.28 -j DROP
   -A DOCKER-USER -i ens18 -p tcp -m conntrack --ctorigdstport 8072 --ctdir ORIGINAL ! -s 192.168.1.28 -j DROP
   COMMIT
   ```

## 3. Installation

Sur le serveur, dans `/opt/opentricot/odoo/` (copie des dossiers `addons/` et
`production/` du dépôt) :

```sh
cd /opt/opentricot/odoo/production
cp .env.exemple .env && chmod 600 .env   # puis mettre des secrets : openssl rand -hex 24
docker compose up -d db
docker compose run --rm odoo -i tricot --load-language=fr_FR --stop-after-init
docker compose up -d
```

Puis, une fois (paramètres système, compte admin) :

```sh
docker compose exec -T odoo odoo shell -d opentricot --no-http <<'EOF'
P = env['ir.config_parameter']
P.set_str('tricot.cors_origins', 'https://opentricot.org,https://www.opentricot.org')
P.set_str('tricot.app_url', 'https://opentricot.org')
P.set_str('web.base.url', 'https://api.opentricot.org')
P.set_str('web.base.url.freeze', 'True')
env.cr.commit()
EOF
```

Le compte `admin` reçoit un mot de passe aléatoire : le changer dans Odoo
(Préférences) dès la première connexion. Il fait partie du groupe
« OpenTricot : modération » (menu **OpenTricot › À modérer**).

## 4. Mise à jour du module

```sh
# depuis le dépôt (machine de développement)
rsync -a --delete --exclude __pycache__ --exclude .env odoo/addons odoo/production odoo-opentricot@odoo-opentricot:/opt/opentricot/odoo/
# sur le serveur
cd /opt/opentricot/odoo/production
docker compose run --rm odoo -u tricot --stop-after-init && docker compose restart odoo
```

Mise à jour d'Odoo lui-même : `docker compose pull && docker compose up -d`.

## 5. Sauvegardes

`backup.sh` sauvegarde la base (`pg_dump`) et les fichiers (filestore) dans
`/var/backups/opentricot`, garde 14 jours. Chaque nuit, par `crontab -e` :

```
30 3 * * * /opt/opentricot/odoo/production/backup.sh >> /var/backups/opentricot/backup.log 2>&1
```

**Copier ces sauvegardes hors de la maison** (NAS, stockage en ligne).

Restauration :

```sh
docker compose stop odoo
docker compose exec -T db dropdb -U odoo --if-exists opentricot
docker compose exec -T db createdb -U odoo opentricot
docker compose exec -T db pg_restore -U odoo -d opentricot < AAAA-MM-JJ_HHMM-base.dump
docker compose run --rm -T --entrypoint sh odoo -c 'mkdir -p /var/lib/odoo && tar -C /var/lib/odoo -xzf -' < AAAA-MM-JJ_HHMM-fichiers.tar.gz
docker compose up -d
```

## Sécurité

- Gestionnaire de bases d'Odoo fermé (`list_db = False`, `/web/database/*`
  refusé par Caddy), une seule base (`dbfilter`).
- PostgreSQL n'est pas exposé ; Odoo n'écoute que derrière Caddy.
- Secrets uniquement dans `production/.env` (jamais versionné).
- L'API n'accepte les écritures qu'en JSON depuis les origines autorisées
  (`tricot.cors_origins`), cookie de session HttpOnly et Secure.
