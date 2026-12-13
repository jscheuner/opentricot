from odoo.tests import HttpCase, tagged

from .test_sync import T1, project, tricot_file


@tagged('post_install', '-at_install')
class TestTricotPortal(HttpCase):

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        portal = cls.env.ref('base.group_portal')
        Users = cls.env['res.users'].with_context(no_reset_password=True)
        cls.alice = Users.create({
            'name': 'Alice', 'login': 'alice-portail@test.local', 'password': 'alice-portail-1',
            'group_ids': [(6, 0, [portal.id])],
        })
        Users.create({
            'name': 'Bob', 'login': 'bob-portail@test.local', 'password': 'bob-portail-1',
            'group_ids': [(6, 0, [portal.id])],
        })
        cls.env['tricot.sync'].with_user(cls.alice).sync({
            'patterns': [{'id': 'pull', 'modified': T1, 'file': tricot_file('pull', 'Pull raglan')}],
            'projects': [project('p1', T1, 12)],
        })
        cls.pattern = cls.env['tricot.pattern'].search([('owner_id', '=', cls.alice.id)])

    def test_owner_sees_patterns_and_downloads(self):
        self.authenticate('alice-portail@test.local', 'alice-portail-1')
        page = self.url_open('/my/tricot')
        self.assertEqual(page.status_code, 200)
        self.assertIn('Pull raglan', page.text)
        self.assertIn('Dos · rang 12, maille 1', page.text)
        self.assertIn('Mes modèles de tricot', self.url_open('/my').text, "carte sur la page Mon compte")
        download = self.url_open(f'/my/tricot/modele/{self.pattern.id}/telecharger')
        self.assertEqual(download.status_code, 200)
        self.assertEqual(download.headers['Content-Type'], 'application/zip')
        self.assertTrue(download.content.startswith(b'PK'))

    def test_other_account_cannot_see_or_download(self):
        self.authenticate('bob-portail@test.local', 'bob-portail-1')
        page = self.url_open('/my/tricot')
        self.assertNotIn('Pull raglan', page.text)
        self.assertEqual(self.url_open(f'/my/tricot/modele/{self.pattern.id}/telecharger').status_code, 404)

    def test_anonymous_is_sent_to_login(self):
        response = self.url_open('/my/tricot', allow_redirects=False)
        self.assertIn(response.status_code, (302, 303))
        self.assertIn('/web/login', response.headers['Location'])
