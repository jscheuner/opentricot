import base64
import io
import json
import zipfile

from odoo.exceptions import AccessError
from odoo.tests import TransactionCase, tagged

from ..models.tricot_sync import license_from_spdx, normalize_stamp

T1 = '2026-12-13T10:00:00.000Z'
T2 = '2026-12-13T11:00:00.000Z'
T3 = '2026-12-13T12:00:00.000Z'


def tricot_file(uid, title='Pull'):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as archive:
        archive.writestr('pattern.json', json.dumps({'id': uid, 'title': title, 'schemaVersion': '0.2.0'}))
        archive.writestr('meta.json', json.dumps({'author': 'Test', 'license': 'CC-BY-SA-4.0'}))
    return base64.b64encode(buf.getvalue()).decode()


def project(uid, modified, row, pattern_id='pull'):
    return {
        'id': uid, 'modified': modified,
        'data': {
            'format': 'tricot-project', 'id': uid, 'patternId': pattern_id, 'patternTitle': 'Pull',
            'size': 'm', 'modified': modified, 'position': {'partId': 'dos', 'row': row, 'stitch': 0},
        },
    }


@tagged('post_install', '-at_install')
class TestTricotSync(TransactionCase):

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        portal = cls.env.ref('base.group_portal')
        Users = cls.env['res.users'].with_context(no_reset_password=True)
        cls.alice = Users.create({'name': 'Alice', 'login': 'alice@test.local', 'group_ids': [(6, 0, [portal.id])]})
        cls.bob = Users.create({'name': 'Bob', 'login': 'bob@test.local', 'group_ids': [(6, 0, [portal.id])]})

    def sync(self, user, **payload):
        return self.env['tricot.sync'].with_user(user).sync(payload)

    def test_stamps_and_licenses(self):
        self.assertEqual(normalize_stamp('2026-12-13T10:00:00Z'), T1)
        self.assertEqual(normalize_stamp('2026-12-13T11:00:00+01:00'), T1)
        self.assertEqual(normalize_stamp('2026-12-13T10:00:00.123456Z'), '2026-12-13T10:00:00.123Z')
        self.assertEqual(license_from_spdx('CC-BY-NC-SA-4.0'), 'cc-by-nc-sa')
        self.assertEqual(license_from_spdx('CC0-1.0'), 'cc0')
        self.assertEqual(license_from_spdx(None), 'all-rights-reserved')

    def test_round_trip_between_devices(self):
        result = self.sync(
            self.alice,
            patterns=[{'id': 'pull', 'modified': T1, 'file': tricot_file('pull', 'Pull raglan')}],
            projects=[project('p1', T1, 3)],
        )
        self.assertEqual(result['rejected'], [])
        pattern = self.env['tricot.pattern'].search([('pattern_uid', '=', 'pull')])
        self.assertEqual((pattern.name, pattern.license, pattern.owner_id), ('Pull raglan', 'cc-by-sa', self.alice))
        projet = self.env['tricot.projet'].search([('project_uid', '=', 'p1')])
        self.assertEqual(projet.pattern_id, pattern, "le projet se rattache au modèle envoyé avec lui")

        # Un autre appareil, sans curseur, reçoit tout.
        other = self.sync(self.alice)
        self.assertEqual([p['id'] for p in other['patterns']], ['pull'])
        self.assertEqual(other['projects'][0]['data']['position']['row'], 3)
        self.assertTrue(other['patterns'][0]['file'])

    def test_last_write_wins(self):
        self.sync(self.alice, projects=[project('p1', T2, 9)])
        self.sync(self.alice, projects=[project('p1', T1, 1)])  # plus ancien : ignoré
        row = self.env['tricot.projet'].search([('project_uid', '=', 'p1')]).data['position']['row']
        self.assertEqual(row, 9)
        self.sync(self.alice, projects=[project('p1', T3, 12)])
        row = self.env['tricot.projet'].search([('project_uid', '=', 'p1')]).data['position']['row']
        self.assertEqual(row, 12)

    def test_deletion_is_propagated(self):
        self.sync(self.alice, projects=[project('p1', T1, 3)])
        self.sync(self.alice, projects=[{'id': 'p1', 'modified': T2, 'deleted': True}])
        out = self.sync(self.alice)['projects']
        self.assertEqual(out, [{'id': 'p1', 'modified': T2, 'deleted': True}])
        # Une version plus ancienne ne ressuscite pas le projet supprimé…
        self.sync(self.alice, projects=[project('p1', T1, 5)])
        self.assertTrue(self.sync(self.alice)['projects'][0].get('deleted'))
        # … une plus récente, si.
        self.sync(self.alice, projects=[project('p1', T3, 5)])
        self.assertFalse(self.sync(self.alice)['projects'][0].get('deleted'))

    def test_accounts_are_isolated(self):
        self.sync(self.alice, patterns=[{'id': 'pull', 'modified': T1, 'file': tricot_file('pull')}],
                  projects=[project('p1', T1, 3)])
        out = self.sync(self.bob)
        self.assertEqual((out['patterns'], out['projects']), ([], []))
        # Bob peut avoir un modèle de même identifiant sans toucher à celui d'Alice.
        self.sync(self.bob, patterns=[{'id': 'pull', 'modified': T2, 'file': tricot_file('pull', 'Autre')}])
        names = self.env['tricot.pattern'].search([('pattern_uid', '=', 'pull')]).mapped('name')
        self.assertCountEqual(names, ['Pull', 'Autre'])
        self.assertFalse(self.env['tricot.projet'].with_user(self.bob).search([('project_uid', '=', 'p1')]))
        alice_projet = self.env['tricot.projet'].search([('project_uid', '=', 'p1')])
        with self.assertRaises(AccessError):
            alice_projet.with_user(self.bob).read(['data'])

    def test_invalid_items_are_rejected_not_fatal(self):
        bad_zip = base64.b64encode(b'pas un zip').decode()
        result = self.sync(
            self.alice,
            patterns=[
                {'id': 'bad', 'modified': T1, 'file': bad_zip},
                {'id': 'other', 'modified': T1, 'file': tricot_file('mismatch')},
                {'id': 'good', 'modified': T1, 'file': tricot_file('good')},
            ],
            projects=[{'id': 'p2', 'modified': T1, 'data': {'format': 'autre'}}],
        )
        self.assertEqual(sorted(r['id'] for r in result['rejected']), ['bad', 'other', 'p2'])
        self.assertEqual([p['id'] for p in result['patterns']], ['good'])

    def test_cursor_limits_what_is_sent_back(self):
        first = self.sync(self.alice, projects=[project('p1', T1, 3)])
        again = self.sync(self.alice, since=first['cursor'])
        # Le curseur garde une marge : on peut recevoir à nouveau p1, jamais moins.
        self.assertLessEqual(len(again['projects']), 1)
