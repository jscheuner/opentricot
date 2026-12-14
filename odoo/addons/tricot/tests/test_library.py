import base64
import io
import json
import zipfile

from odoo.exceptions import AccessError
from odoo.tests import HttpCase, tagged

from .test_sync import T1, T2, tricot_file

ORIGIN = 'http://localhost:8137'


def copy_file(uid, title, copied_from=None):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as archive:
        archive.writestr('pattern.json', json.dumps({'id': uid, 'title': title, 'schemaVersion': '0.2.0'}))
        meta = {'author': 'Test'}
        if copied_from:
            meta['copiedFrom'] = copied_from
        archive.writestr('meta.json', json.dumps(meta))
    return base64.b64encode(buf.getvalue()).decode()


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

    def test_copies_cannot_be_republished(self):
        self.public.action_approve()
        Sync = self.env['tricot.sync']
        # Bob ouvre le modèle public : sa copie porte « copiedFrom ».
        Sync.with_user(self.bob).sync({'patterns': [{
            'id': 'pull-public', 'modified': T2,
            'file': copy_file('pull-public', 'Pull public', {'title': 'Pull public', 'author': 'Test', 'modified': T1}),
        }]})
        copy = self.env['tricot.pattern'].search([('pattern_uid', '=', 'pull-public'), ('owner_id', '=', self.bob.id)])
        self.assertEqual(copy.copied_from, 'Pull public — Test')
        self.assertNotEqual(copy, self.public, "la copie est un enregistrement de Bob, l'original reste à Alice")

        self.login(self.bob)
        mine = self.call('bibliotheque').json()['mine']
        self.assertEqual([m['copyOf'] for m in mine], ['Pull public — Test'])
        refused = self.call(f'bibliotheque/{copy.id}/publier', {'publish': True})
        self.assertEqual(refused.status_code, 403)
        self.assertIn('seul son auteur', refused.json()['error'])

        # Même sans « copiedFrom » (fichier retouché), le même identifiant trahit la copie.
        Sync.with_user(self.bob).sync({'patterns': [{
            'id': 'pull-public', 'modified': '2026-12-13T13:00:00.000Z', 'file': copy_file('pull-public', 'Mon pull'),
        }]})
        self.assertFalse(copy.copied_from)
        self.assertEqual(self.call(f'bibliotheque/{copy.id}/publier', {'publish': True}).status_code, 403)
        self.assertEqual(copy.moderation_state, 'none')
