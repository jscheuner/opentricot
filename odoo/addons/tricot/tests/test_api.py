import json

from odoo.tests import HttpCase, tagged

ORIGIN = 'http://localhost:8137'


@tagged('post_install', '-at_install')
class TestTricotApi(HttpCase):

    def call(self, path, body=None, origin=ORIGIN, content_type='application/json', method=None):
        headers = {'Origin': origin} if origin else {}
        if body is not None:
            headers['Content-Type'] = content_type
        response = self.url_open(
            f'/api/tricot/{path}', data=None if body is None else json.dumps(body),
            headers=headers, method=method or ('POST' if body is not None else 'GET'),
        )
        return response

    def test_cors(self):
        preflight = self.call('sync', method='OPTIONS')
        self.assertEqual(preflight.status_code, 204)
        self.assertEqual(preflight.headers['Access-Control-Allow-Origin'], ORIGIN)
        self.assertEqual(preflight.headers['Access-Control-Allow-Credentials'], 'true')
        foreign = self.call('session', origin='https://ailleurs.example')
        self.assertNotIn('Access-Control-Allow-Origin', foreign.headers)

    def test_writes_require_allowed_origin_and_json(self):
        self.assertEqual(self.call('login', {'login': 'x', 'password': 'y'}, origin='https://ailleurs.example').status_code, 403)
        self.assertEqual(self.call('login', {'login': 'x', 'password': 'y'}, content_type='text/plain').status_code, 415)

    def test_signup_login_sync_logout(self):
        self.assertEqual(self.call('session').json(), {'user': None})
        self.assertEqual(self.call('sync', {}).status_code, 401)

        created = self.call('signup', {'name': 'Claire', 'login': 'Claire@Test.local', 'password': 'motdepasse1'})
        self.assertEqual(created.status_code, 201, created.text)
        self.assertEqual(created.json()['user']['login'], 'claire@test.local')
        user = self.env['res.users'].search([('login', '=', 'claire@test.local')])
        self.assertTrue(user._is_portal(), "les comptes créés depuis l'application sont des comptes portail")

        self.assertEqual(self.call('signup', {'name': 'C', 'login': 'claire@test.local', 'password': 'motdepasse1'}).status_code, 409)
        self.assertEqual(self.call('session').json()['user']['name'], 'Claire')
        synced = self.call('sync', {'projects': []})
        self.assertEqual(synced.status_code, 200)
        self.assertIn('cursor', synced.json())

        self.call('logout', {})
        self.assertEqual(self.call('session').json(), {'user': None})
        self.assertEqual(self.call('login', {'login': 'claire@test.local', 'password': 'faux'}).status_code, 401)
        self.assertEqual(self.call('login', {'login': 'claire@test.local', 'password': 'motdepasse1'}).status_code, 200)

    def test_signup_checks_input(self):
        self.assertEqual(self.call('signup', {'name': 'D', 'login': 'pas-un-mail', 'password': 'motdepasse1'}).status_code, 400)
        self.assertEqual(self.call('signup', {'name': 'D', 'login': 'd@test.local', 'password': 'court'}).status_code, 400)
