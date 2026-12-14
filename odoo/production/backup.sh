#!/bin/sh
# Sauvegarde de la base et des fichiers (pièces jointes) d'OpenTricot.
# Lancée chaque nuit par cron (voir README.md) ; garde 14 jours.
# Restauration : voir README.md.
set -eu
cd "$(dirname "$0")"
. ./.env
DEST="${BACKUP_DIR:-/var/backups/opentricot}"
STAMP=$(date +%Y-%m-%d_%H%M)
mkdir -p "$DEST"
docker compose exec -T db pg_dump -U odoo -Fc "${ODOO_DB:-opentricot}" > "$DEST/$STAMP-base.dump"
docker compose exec -T odoo tar -C /var/lib/odoo -czf - filestore > "$DEST/$STAMP-fichiers.tar.gz"
find "$DEST" -type f -mtime +14 -delete
echo "Sauvegarde : $DEST/$STAMP-*"
