"""Espace « Mon compte » (portail Odoo) : la personne retrouve ses modèles et
ses tricots synchronisés depuis l'application, et télécharge ses `.tricot`.

Les droits sont ceux du module (`security/ir.access.csv`) : on lit toujours
avec l'utilisateur connecté, jamais en sudo, si bien qu'un modèle d'un autre
compte est introuvable ici.
"""

import io
import json
import zipfile
from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from odoo import http
from odoo.http import request
from odoo.http.stream import content_disposition

from odoo.addons.portal.controllers.portal import CustomerPortal

DEFAULT_APP_URL = 'https://opentricot.org'


class TricotPortal(CustomerPortal):

    def _prepare_portal_counter_values(self, counter):
        if counter == 'tricot_count':
            return 'tricot.pattern', [('owner_id', '=', request.env.uid)], 'read'
        return super()._prepare_portal_counter_values(counter)

    @http.route('/my/tricot', type='http', auth='user', website=True, readonly=True)
    def portal_my_tricot(self, **kw):
        uid = request.env.uid
        patterns = request.env['tricot.pattern'].search([('owner_id', '=', uid)], order='client_modified desc, id desc')
        projets = request.env['tricot.projet'].search([('user_id', '=', uid)], order='client_modified desc, id desc')
        names = PatternNames()
        values = self._prepare_portal_layout_values()
        values.update({
            'page_name': 'tricot',
            'patterns': patterns,
            'projets': projets,
            'position_label': names.position_label,
            'size_label': names.size_label,
            'stamp_label': stamp_label,
            'app_url': request.env['ir.config_parameter'].sudo().get_str('tricot.app_url') or DEFAULT_APP_URL,
        })
        return request.render('tricot.portal_my_tricot', values)

    @http.route('/my/tricot/modele/<int:pattern_id>/telecharger', type='http', auth='user', website=True, readonly=True)
    def portal_tricot_download(self, pattern_id, **kw):
        # Recherche avec les droits de la personne connectée : rien si ce n'est pas son modèle.
        pattern = request.env['tricot.pattern'].search(
            [('id', '=', pattern_id), ('owner_id', '=', request.env.uid)], limit=1,
        )
        if not pattern or not pattern.file:
            raise request.not_found()
        content = pattern.file.content
        filename = pattern.file_name or 'modele.tricot'
        return request.make_response(content, headers=[
            ('Content-Type', 'application/zip'),
            ('Content-Length', str(len(content))),
            ('Content-Disposition', content_disposition(filename)),
        ])


class PatternNames:
    """Noms lisibles (parties, tailles, rang ou tour) lus dans le pattern.json du
    modèle lié au projet ; à défaut, l'identifiant technique."""

    def __init__(self):
        self._cache = {}  # le temps d'une page : un fichier lu une seule fois

    def _info(self, projet):
        pattern = projet.pattern_id
        if not pattern or not pattern.file:
            return {}
        key = (pattern.id, pattern.client_modified)
        if key not in self._cache:
            try:
                with zipfile.ZipFile(io.BytesIO(pattern.file.content)) as archive:
                    data = json.loads(archive.read('pattern.json'))
                self._cache[key] = {
                    'parts': {p.get('id'): p for p in data.get('parts', []) if isinstance(p, dict)},
                    'sizes': {s.get('id'): s.get('label') for s in data.get('sizes', []) if isinstance(s, dict)},
                }
            except (zipfile.BadZipFile, KeyError, ValueError):
                self._cache[key] = {}
        return self._cache[key]

    def size_label(self, projet):
        return self._info(projet).get('sizes', {}).get(projet.size) or projet.size or ''

    def position_label(self, projet):
        """« Empiècement raglan · tour 14, maille 53 »."""
        position = (projet.data or {}).get('position') or {}
        if not position:
            return ''
        part_id = position.get('partId') or ''
        part = self._info(projet).get('parts', {}).get(part_id) or {}
        label = part.get('name') or part_id.replace('-', ' ').capitalize()
        row, stitch = position.get('row'), position.get('stitch')
        if row:
            label += f" · {'tour' if part.get('construction') == 'round' else 'rang'} {row}"
            if isinstance(stitch, int):
                label += f', maille {stitch + 1}'
        return label


def stamp_label(stamp):
    """Date ISO de l'appareil → « 13.12.2026 14:02 », dans le fuseau de la personne."""
    if not stamp:
        return ''
    try:
        moment = datetime.fromisoformat(stamp.replace('Z', '+00:00'))
    except ValueError:
        return stamp
    try:
        moment = moment.astimezone(ZoneInfo(request.env.user.tz or 'Europe/Zurich'))
    except (ZoneInfoNotFoundError, ValueError):  # fuseau inconnu : on reste en UTC
        moment = moment.astimezone(timezone.utc)
    return moment.strftime('%d.%m.%Y %H:%M')
