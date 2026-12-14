"""Synchronisation entre l'application OpenTricot et le compte en ligne.

Principe (le même que `src/engine/sync.ts` côté navigateur) :

- chaque enregistrement (modèle ou projet) porte la date `modified` donnée
  par l'appareil qui l'a modifié en dernier ; **le plus récent gagne** ;
- une suppression est envoyée comme une « trace » (`deleted: true`) datée,
  conservée ici en archivant l'enregistrement (`active = False`), pour être
  propagée aux autres appareils ;
- l'appareil envoie ce qui a changé chez lui depuis son dernier envoi, et
  reçoit tout ce qui a changé ici depuis son dernier `cursor`.

Le contenu reste celui de l'application : le fichier `.tricot` (ZIP) pour un
modèle, le projet JSON tel quel pour une progression. Le serveur n'en extrait
que de quoi chercher et afficher (titre, auteur, licence, taille).
"""

import base64
import binascii
import io
import json
import re
import zipfile
from datetime import datetime, timedelta, timezone

from odoo import api, models
from odoo.exceptions import ValidationError

# Fichier .tricot accepté au plus (images comprises).
MAX_TRICOT_BYTES = 20 * 1024 * 1024
# Un identifiant du format : lettres, chiffres, tirets (voir pattern.schema.json).
UID_RE = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$')
# Marge de sécurité du curseur : une transaction concurrente plus lente peut
# écrire avec une date un peu antérieure. Renvoyer deux fois est sans effet.
CURSOR_MARGIN = timedelta(seconds=30)

SPDX_TO_LICENSE = {
    'cc-by': 'cc-by',
    'cc-by-sa': 'cc-by-sa',
    'cc-by-nc': 'cc-by-nc',
    'cc-by-nc-sa': 'cc-by-nc-sa',
    'cc-by-nd': 'cc-by-nd',
    'cc-by-nc-nd': 'cc-by-nc-nd',
    'cc0': 'cc0',
}


def normalize_stamp(value):
    """Date ISO 8601 → forme canonique UTC à la milliseconde (`…T12:00:00.000Z`),
    celle que produit `Date.prototype.toISOString()` : comparable comme texte."""
    if not isinstance(value, str) or not value:
        raise ValidationError("Date de modification manquante.")
    try:
        moment = datetime.fromisoformat(value.replace('Z', '+00:00'))
    except ValueError as error:
        raise ValidationError(f"Date de modification invalide : {value!r}") from error
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    moment = moment.astimezone(timezone.utc)
    return moment.strftime('%Y-%m-%dT%H:%M:%S.') + f'{moment.microsecond // 1000:03d}Z'


def is_newer(incoming, existing):
    """Vrai si `incoming` est strictement plus récent (absent = le plus ancien)."""
    return not existing or incoming > existing


def copied_label(value):
    """« Pull du dimanche — Atelier Laine » depuis le champ copiedFrom de meta.json."""
    if not isinstance(value, dict):
        return False
    title = str(value.get('title') or '').strip()
    author = str(value.get('author') or '').strip()
    return (' — '.join(p for p in (title, author) if p) or 'modèle de bibliothèque')[:256]


def license_from_spdx(value):
    key = (value or '').strip().lower()
    key = re.sub(r'-\d+(\.\d+)?$', '', key)  # « CC-BY-SA-4.0 » → « cc-by-sa »
    return SPDX_TO_LICENSE.get(key, 'all-rights-reserved')


def read_tricot(data):
    """Décode un fichier .tricot (base64) et en extrait le résumé utile au serveur."""
    try:
        raw = base64.b64decode(data, validate=True)
    except (binascii.Error, ValueError, TypeError) as error:
        raise ValidationError("Fichier .tricot mal encodé.") from error
    if len(raw) > MAX_TRICOT_BYTES:
        raise ValidationError("Fichier .tricot trop volumineux (20 Mo au plus).")
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            pattern = json.loads(archive.read('pattern.json'))
            meta = json.loads(archive.read('meta.json')) if 'meta.json' in archive.namelist() else {}
    except (zipfile.BadZipFile, KeyError, ValueError) as error:
        raise ValidationError("Ce n'est pas un fichier .tricot lisible (pattern.json manquant ?).") from error
    if not isinstance(pattern, dict) or not isinstance(meta, dict):
        raise ValidationError("pattern.json et meta.json doivent être des objets.")
    return raw, pattern, meta


class TricotSync(models.AbstractModel):
    _name = 'tricot.sync'
    _description = 'Synchronisation OpenTricot'

    # ------------------------------------------------------------------
    # Point d'entrée
    # ------------------------------------------------------------------

    @api.model
    def sync(self, payload):
        """Applique les changements envoyés par l'appareil, puis renvoie ceux du compte.

        payload = {
            "since": "<cursor reçu la dernière fois>" | null,
            "patterns": [{"id", "modified", "deleted"?, "file"? (base64 .tricot)}],
            "projects": [{"id", "modified", "deleted"?, "data"? (projet JSON)}],
        }
        """
        if self.env.user._is_public():
            raise ValidationError("Connexion requise.")
        if not isinstance(payload, dict):
            raise ValidationError("Requête de synchronisation invalide.")

        started = datetime.now(timezone.utc)
        since = payload.get('since')
        since_dt = None
        if since:
            since_dt = datetime.fromisoformat(normalize_stamp(since).replace('Z', '+00:00'))

        rejected = []
        # Les modèles d'abord : un projet reçu dans la même requête peut s'y rattacher.
        for item in self._items(payload, 'patterns'):
            try:
                with self.env.cr.savepoint():
                    self._apply_pattern(item)
            except ValidationError as error:
                rejected.append({'kind': 'pattern', 'id': item.get('id'), 'error': str(error)})
        for item in self._items(payload, 'projects'):
            try:
                with self.env.cr.savepoint():
                    self._apply_project(item)
            except ValidationError as error:
                rejected.append({'kind': 'project', 'id': item.get('id'), 'error': str(error)})

        return {
            'cursor': normalize_stamp((started - CURSOR_MARGIN).isoformat()),
            'patterns': [self._pattern_out(p) for p in self._changed('tricot.pattern', 'owner_id', since_dt)],
            'projects': [self._project_out(p) for p in self._changed('tricot.projet', 'user_id', since_dt)],
            'rejected': rejected,
        }

    @api.model
    def _items(self, payload, key):
        items = payload.get(key) or []
        if not isinstance(items, list):
            raise ValidationError(f"« {key} » doit être une liste.")
        return [item for item in items if isinstance(item, dict)]

    @api.model
    def _changed(self, model, user_field, since_dt):
        domain = [(user_field, '=', self.env.uid)]
        if since_dt:
            # write_date est stockée sans fuseau, en UTC.
            domain.append(('write_date', '>=', since_dt.replace(tzinfo=None)))
        return self.env[model].with_context(active_test=False).search(domain)

    @api.model
    def _check_uid(self, value):
        if not isinstance(value, str) or not UID_RE.match(value):
            raise ValidationError(f"Identifiant invalide : {value!r}")
        return value

    # ------------------------------------------------------------------
    # Modèles (.tricot)
    # ------------------------------------------------------------------

    @api.model
    def _apply_pattern(self, item):
        uid = self._check_uid(item.get('id'))
        modified = normalize_stamp(item.get('modified'))
        Pattern = self.env['tricot.pattern'].with_context(active_test=False, mail_create_nolog=True, tracking_disable=True)
        record = Pattern.search([('owner_id', '=', self.env.uid), ('pattern_uid', '=', uid)], limit=1)
        if record and not is_newer(modified, record.client_modified):
            return  # le compte a déjà une version aussi récente

        if item.get('deleted'):
            if record:
                record.write({'active': False, 'client_modified': modified})
            else:
                # Trace d'un modèle jamais envoyé : on la garde pour les autres appareils.
                Pattern.create({
                    'name': uid, 'pattern_uid': uid, 'active': False, 'client_modified': modified,
                })
            return

        raw, pattern, meta = read_tricot(item.get('file'))
        if pattern.get('id') != uid:
            raise ValidationError("L'identifiant du fichier ne correspond pas à celui envoyé.")
        title = str(pattern.get('title') or meta.get('title') or uid)[:256]
        values = {
            'name': title,
            'pattern_uid': uid,
            'active': True,
            'client_modified': modified,
            'file': base64.b64encode(raw).decode(),
            'file_name': re.sub(r'[^\w-]+', '-', title.lower()).strip('-') + '.tricot',
            'format_version': str(pattern.get('schemaVersion') or '')[:32],
            'author': str(meta.get('author') or '')[:256] or False,
            'license': license_from_spdx(meta.get('license')),
            'copied_from': copied_label(meta.get('copiedFrom')),
            'size_labels': ' · '.join(
                str(s.get('label') or s.get('id'))
                for s in pattern.get('sizes') or [] if isinstance(s, dict))[:256] or False,
        }
        if record:
            record.write(values)
        else:
            Pattern.create(values)

    @api.model
    def _pattern_out(self, record):
        out = {'id': record.pattern_uid, 'modified': record.client_modified}
        if not record.active or not record.file:
            out['deleted'] = True
        else:
            out['file'] = base64.b64encode(record.file.content).decode()
        return out

    # ------------------------------------------------------------------
    # Projets (progression)
    # ------------------------------------------------------------------

    @api.model
    def _apply_project(self, item):
        uid = self._check_uid(item.get('id'))
        modified = normalize_stamp(item.get('modified'))
        Projet = self.env['tricot.projet'].with_context(active_test=False)
        record = Projet.search([('user_id', '=', self.env.uid), ('project_uid', '=', uid)], limit=1)
        if record and not is_newer(modified, record.client_modified):
            return

        if item.get('deleted'):
            if record:
                record.write({'active': False, 'client_modified': modified})
            else:
                Projet.create({'name': uid, 'project_uid': uid, 'active': False, 'client_modified': modified})
            return

        data = item.get('data')
        if not isinstance(data, dict) or data.get('format') != 'tricot-project' or data.get('id') != uid:
            raise ValidationError("Projet invalide : format « tricot-project » et identifiant attendus.")
        data = dict(data, modified=modified)
        pattern_uid = data.get('patternId')
        pattern = self.env['tricot.pattern'].search(
            [('owner_id', '=', self.env.uid), ('pattern_uid', '=', pattern_uid)], limit=1,
        ) if isinstance(pattern_uid, str) else self.env['tricot.pattern']
        values = {
            'name': str(data.get('name') or data.get('patternTitle') or uid)[:256],
            'project_uid': uid,
            'active': True,
            'client_modified': modified,
            'data': data,
            'pattern_id': pattern.id or False,
            'pattern_title': str(data.get('patternTitle') or '')[:256] or False,
            'size': str(data.get('size') or '')[:64] or False,
            'finished': bool(data.get('finished')),
        }
        if record:
            record.write(values)
        else:
            Projet.create(values)

    @api.model
    def _project_out(self, record):
        out = {'id': record.project_uid, 'modified': record.client_modified}
        if not record.active or not record.data:
            out['deleted'] = True
        else:
            out['data'] = record.data
        return out
