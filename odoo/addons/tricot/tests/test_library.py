import json

from odoo.exceptions import AccessError
from odoo.tests import HttpCase, tagged

from .test_sync import T1, T2, tricot_file

ORIGIN = 'http://localhost:8137'


@tagged('post_install', '-at_install')
class TestTricotLibrary(HttpCase):

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        portal = cls.env.ref('base.group_portal')
        Users = cls.env['res.users'].with_context(no_reset_password=True)
        cls.alice = Users.create({'name': 'Alice Secret', 'login': 'alice-lib@test.local', 'password': 'motdepasse1',
                                  'group_ids': [(6, 0, [portal.id])]})
        cls.bob = Users.create({'name': 'Bob', 'login': 'bob-lib@test.local', 'password': 'motdepasse1',
                                'group_ids': [(6, 0, [portal.id])]})
        Sync = cls.env['tricot.sync']
        Sync.with_user(cls.alice).sync({'patterns': [
            {'id': 'pull-public', 'modified': T1, 'file': tricot_file('pull-public', 'Pull public')},
            {'id': 'bonnet-prive', 'modified': T1, 'file': tricot_file('bonnet-prive', 'Bonnet privé')},
        ]})
        Pattern = cls.env['tricot.pattern']
        cls.public = Pattern.search([('pattern_uid', '=', 'pull-public')])
        cls.private = Pattern.search([('pattern_uid', '=', 'bonnet-prive')])

    def call(self, path, body=None):
        headers = {'Origin': ORIGIN}
        if body is not None:
            headers['Content-Type'] = 'application/json'
        return self.url_open(f'/api/tricot/{path}', data=None if body is None else json.dumps(body),
                             headers=headers, method='POST' if body is not None else 'GET')

    def login(self, user):
        self.assertEqual(self.call('login', {'login': user.login, 'password': 'motdepasse1'}).status_code, 200)

    def test_author_cannot_self_approve(self):
        pattern = self.public.with_user(self.alice)
        with self.assertRaises(AccessError):
            pattern.write({'moderation_state': 'approved'})
        pattern.action_publish()
        self.assertEqual((pattern.visibility, pattern.moderation_state), ('public', 'pending'))

    def test_library_flow(self):
        # Rien de public au départ.
        self.assertEqual(self.call('bibliotheque').json()['public'], [])

        # Alice propose son pull : en attente, visible d'elle seule.
        self.login(self.alice)
        listed = self.call('bibliotheque').json()
        self.assertEqual({m['title'] for m in listed['mine']}, {'Pull public', 'Bonnet privé'})
        proposed = self.call(f'bibliotheque/{self.public.id}/publier', {'publish': True})
        self.assertEqual(proposed.json()['state'], 'pending')
        self.call('logout', {})
        self.assertEqual(self.call('bibliotheque').json()['public'], [])

        # La modération approuve : visible sans compte, fichier téléchargeable.
        self.public.action_approve()
        listed = self.call('bibliotheque').json()
        self.assertEqual([m['title'] for m in listed['public']], ['Pull public'])
        self.assertEqual(listed['mine'], [])
        self.assertNotIn('Alice Secret', json.dumps(listed), "le nom du compte n'est jamais public")
        self.assertEqual(self.call(f'bibliotheque/{self.public.id}/fichier').status_code, 200)
        self.assertEqual(self.call(f'bibliotheque/{self.private.id}/fichier').status_code, 404)

        # Bob ne voit pas le modèle privé d'Alice et ne peut pas retirer le sien.
        self.login(self.bob)
        self.assertEqual(self.call(f'bibliotheque/{self.private.id}/fichier').status_code, 404)
        self.assertEqual(self.call(f'bibliotheque/{self.public.id}/publier', {'publish': False}).status_code, 404)
        self.call('logout', {})

        # Alice modifie son modèle publié : il repasse par la modération.
        self.env['tricot.sync'].with_user(self.alice).sync({'patterns': [
            {'id': 'pull-public', 'modified': T2, 'file': tricot_file('pull-public', 'Pull public v2')},
        ]})
        self.assertEqual(self.public.moderation_state, 'pending')
        self.assertEqual(self.call('bibliotheque').json()['public'], [])
