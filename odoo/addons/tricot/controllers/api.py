"""API de l'application OpenTricot : `/api/tricot/...`

- Authentification par la **session Odoo** (cookie `session_id`, HttpOnly) :
  jamais de clé API dans le JavaScript.
- L'application est servie depuis une autre origine (https://opentricot.org,
  ou http://localhost:8137 en développement) : réponses **CORS** avec
  `credentials`, limitées aux origines listées dans le paramètre système
  `tricot.cors_origins`.
- Protection CSRF : les requêtes qui modifient quelque chose doivent venir
  d'une origine autorisée et être en JSON (ce qui impose une requête de
  contrôle préalable CORS au navigateur).
"""

import json
import logging

from werkzeug.exceptions import BadRequest

from odoo import http
from odoo.exceptions import AccessDenied, AccessError, UserError, ValidationError
from odoo.http import request
from odoo.http.session import authenticate, logout

_logger = logging.getLogger(__name__)

DEFAULT_ORIGINS = 'https://opentricot.org,http://localhost:8137,http://127.0.0.1:8137'
API_METHODS = ['GET', 'POST', 'OPTIONS']
MAX_BODY = 100 * 1024 * 1024  # plusieurs modèles avec photos


def allowed_origins():
    value = request.env['ir.config_parameter'].sudo().get_str('tricot.cors_origins') or DEFAULT_ORIGINS
    return {origin.strip().rstrip('/') for origin in value.split(',') if origin.strip()}


def cors_headers():
    origin = request.httprequest.headers.get('Origin')
    if not origin or origin not in allowed_origins():
        return []
    return [
        ('Access-Control-Allow-Origin', origin),
        ('Access-Control-Allow-Credentials', 'true'),
        ('Access-Control-Allow-Methods', ', '.join(API_METHODS)),
        ('Access-Control-Allow-Headers', 'Content-Type'),
        ('Access-Control-Max-Age', '600'),
        ('Vary', 'Origin'),
    ]


def reply(data, status=200):
    return request.make_json_response(data, headers=cors_headers(), status=status)


def error(message, status):
    return reply({'error': message}, status=status)


def user_info():
    user = request.env.user
    if user._is_public():
        return None
    return {'id': user.id, 'name': user.name, 'login': user.login}


def api_route(path, methods=('GET',), write=False):
    """Route JSON de l'API : CORS, contrôle préalable, erreurs en JSON."""

    def decorator(func):
        @http.route(path, type='http', auth='public', methods=[*methods, 'OPTIONS'],
                    csrf=False, save_session=True, readonly=False, max_content_length=MAX_BODY)
        def wrapper(self, **kwargs):
            if request.httprequest.method == 'OPTIONS':
                return request.make_response('', headers=cors_headers(), status=204)
            if write:
                origin = request.httprequest.headers.get('Origin')
                if origin and origin not in allowed_origins():
                    return error("Origine non autorisée.", 403)
                if request.httprequest.mimetype != 'application/json':
                    return error("Requête JSON attendue.", 415)
            body = {}
            if request.httprequest.method == 'POST':
                try:
                    body = json.loads(request.httprequest.get_data(as_text=True) or '{}')
                except ValueError:
                    return error("JSON invalide.", 400)
            try:
                return func(self, body)
            except (AccessDenied, AccessError):
                return error("Accès refusé.", 403)
            except (UserError, ValidationError) as exc:
                request.env.cr.rollback()
                return error(str(exc), 400)
            except BadRequest as exc:
                return error(exc.description or "Requête invalide.", 400)

        wrapper.__name__ = func.__name__
        return wrapper

    return decorator


class TricotApi(http.Controller):

    @api_route('/api/tricot/session')
    def session(self, body):
        """Qui est connecté ? (null si personne)"""
        return reply({'user': user_info()})

    @api_route('/api/tricot/login', methods=('POST',), write=True)
    def login(self, body):
        login, password = body.get('login'), body.get('password')
        if not isinstance(login, str) or not isinstance(password, str) or not login or not password:
            return error("E-mail et mot de passe requis.", 400)
        credential = {'login': login.strip(), 'password': password, 'type': 'password'}
        try:
            auth_info = authenticate(request.session, request.env, credential)
        except AccessDenied:
            return error("E-mail ou mot de passe incorrect.", 401)
        if not request.session.uid:
            # Double authentification activée sur ce compte : à faire sur le site Odoo.
            return error("Ce compte demande une double authentification, non prise en charge ici.", 401)
        request.session.db = request.db
        return reply({'user': user_info() or {'id': auth_info['uid']}})

    @api_route('/api/tricot/logout', methods=('POST',), write=True)
    def logout(self, body):
        logout(request.session, keep_db=True)
        return reply({'user': None})

    @api_route('/api/tricot/signup', methods=('POST',), write=True)
    def signup(self, body):
        """Crée un compte portail (gratuit) puis ouvre la session."""
        name = (body.get('name') or '').strip() if isinstance(body.get('name'), str) else ''
        login = (body.get('login') or '').strip().lower() if isinstance(body.get('login'), str) else ''
        password = body.get('password') if isinstance(body.get('password'), str) else ''
        if not name or '@' not in login:
            return error("Nom et adresse e-mail requis.", 400)
        if len(password) < 8:
            return error("Le mot de passe doit faire au moins 8 caractères.", 400)
        Users = request.env['res.users'].sudo()
        if Users.with_context(active_test=False).search_count([('login', '=', login)], limit=1):
            return error("Un compte existe déjà avec cette adresse e-mail.", 409)
        values = {'name': name, 'login': login, 'password': password}
        if request.env['res.lang'].sudo().search_count([('code', '=', 'fr_FR')], limit=1):
            values['lang'] = 'fr_FR'  # interface française d'abord
        try:
            Users.signup(values)
        except Exception as exc:  # SignupError, UserError : message lisible pour l'utilisateur
            request.env.cr.rollback()
            _logger.info("Inscription refusée pour %s : %s", login, exc)
            return error("Inscription impossible : " + str(exc), 400)
        request.env.cr.commit()  # le compte doit exister pour la connexion qui suit
        authenticate(request.session, request.env, {'login': login, 'password': password, 'type': 'password'})
        request.session.db = request.db
        return reply({'user': user_info()}, status=201)

    @api_route('/api/tricot/sync', methods=('POST',), write=True)
    def sync(self, body):
        if request.env.user._is_public():
            return error("Connexion requise.", 401)
        return reply(request.env['tricot.sync'].sync(body))
