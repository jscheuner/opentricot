from odoo import api, fields, models
from odoo.exceptions import AccessError

# Licences Creative Commons proposées aux auteurs (enregistrées aussi dans meta.json).
LICENSES = [
    ('cc-by', 'CC BY 4.0'),
    ('cc-by-sa', 'CC BY-SA 4.0'),
    ('cc-by-nc', 'CC BY-NC 4.0'),
    ('cc-by-nc-sa', 'CC BY-NC-SA 4.0'),
    ('cc-by-nd', 'CC BY-ND 4.0'),
    ('cc-by-nc-nd', 'CC BY-NC-ND 4.0'),
    ('cc0', 'CC0 (domaine public)'),
    ('all-rights-reserved', 'Tous droits réservés'),
]


class TricotPattern(models.Model):
    """Un modèle .tricot enregistré en ligne. Le fichier reste la source de vérité :
    les champs ci-dessous en sont un résumé pour la recherche et l'affichage."""

    _name = 'tricot.pattern'
    _description = 'Modèle de tricot'
    _inherit = ['mail.thread']
    _order = 'write_date desc'

    name = fields.Char('Titre', required=True, tracking=True)
    active = fields.Boolean(
        'Actif', default=True,
        help="Un modèle supprimé depuis l'application est archivé : l'archive sert de trace "
             "pour propager la suppression aux autres appareils.")
    pattern_uid = fields.Char(
        'Identifiant du modèle', index=True,
        help="Champ « id » de pattern.json, pour retrouver le même modèle d'un appareil à l'autre.")
    client_modified = fields.Char(
        'Modifié sur l\'appareil',
        help="Date de modification ISO 8601 donnée par l'application (dernier enregistrement gagnant).")
    owner_id = fields.Many2one(
        'res.users', 'Propriétaire', required=True, index=True,
        default=lambda self: self.env.user, ondelete='cascade')
    author = fields.Char('Auteur', help="Auteur indiqué dans meta.json.")
    license = fields.Selection(LICENSES, 'Licence', default='cc-by', required=True)
    visibility = fields.Selection(
        [('private', 'Privé'), ('public', 'Public'), ('premium', 'Premium (prévu)')],
        'Visibilité', default='private', required=True, tracking=True)
    moderation_state = fields.Selection(
        [('none', 'Non soumis'), ('pending', 'En attente'), ('approved', 'Approuvé'), ('refused', 'Refusé')],
        'Modération', default='none', required=True, tracking=True)
    tag_ids = fields.Many2many('tricot.tag', string='Étiquettes')
    file = fields.Binary('Fichier .tricot', attachment=True)
    file_name = fields.Char('Nom du fichier')
    format_version = fields.Char('Version du format', help="schemaVersion de pattern.json (ex. 0.2.0).")
    size_labels = fields.Char('Tailles', help="Tailles proposées par le modèle (lues dans pattern.json).")
    published_on = fields.Datetime('Proposé à la bibliothèque le', readonly=True)
    copied_from = fields.Char(
        'Copie de', help="Le modèle est une copie d'un modèle de bibliothèque (meta.json, « copiedFrom ») : "
                         "titre et auteur de l'original.")
    image = fields.Image('Photo', max_width=1024, max_height=1024)
    projet_ids = fields.One2many('tricot.projet', 'pattern_id', 'Projets')
    projet_count = fields.Integer('Nombre de projets', compute='_compute_projet_count')

    _owner_pattern_uid_uniq = models.Constraint(
        'unique (owner_id, pattern_uid)', "Ce modèle est déjà enregistré pour cet utilisateur.")

    @api.depends('projet_ids')
    def _compute_projet_count(self):
        for pattern in self:
            pattern.projet_count = len(pattern.projet_ids)

    def _is_moderator(self):
        return self.env.su or self.env.user.has_group('tricot.group_tricot_moderator')

    def write(self, vals):
        if not self._is_moderator():
            # Seule la modération approuve ou refuse : un auteur ne peut pas
            # publier directement dans la bibliothèque.
            if vals.get('moderation_state') in ('approved', 'refused'):
                raise AccessError("Seule la modération peut approuver ou refuser un modèle.")
            # Un modèle déjà publié et modifié repasse par la modération.
            if 'file' in vals:
                self.filtered(lambda p: p.moderation_state == 'approved').sudo().write(
                    {'moderation_state': 'pending'})
        return super().write(vals)

    def _original(self):
        """Le modèle publié par quelqu'un d'autre dont celui-ci est une copie (même
        identifiant), s'il est dans la bibliothèque ou en attente d'y entrer."""
        self.ensure_one()
        if not self.pattern_uid:
            return self.browse()
        return self.sudo().search([
            ('pattern_uid', '=', self.pattern_uid), ('owner_id', '!=', self.owner_id.id),
            ('visibility', '=', 'public'), ('moderation_state', 'in', ('pending', 'approved')),
        ], order='create_date asc', limit=1)

    def _is_copy(self):
        self.ensure_one()
        return bool(self.copied_from) or bool(self._original())

    def action_publish(self):
        """Demande de l'auteur : proposer le modèle à la bibliothèque publique.
        Une copie du modèle de quelqu'un d'autre ne peut pas être proposée."""
        for pattern in self:
            if pattern._is_copy() and not self._is_moderator():
                raise AccessError("Ce modèle est une copie d'un modèle de la bibliothèque : "
                                  "seul son auteur peut le proposer.")
            values = {'visibility': 'public'}
            if pattern.moderation_state != 'approved':
                values.update(moderation_state='pending', published_on=fields.Datetime.now())
            pattern.write(values)

    def action_unpublish(self):
        """Retirer le modèle de la bibliothèque (il reste dans le compte)."""
        self.write({'visibility': 'private', 'moderation_state': 'none'})

    def action_submit_moderation(self):
        self.filtered(lambda p: p.moderation_state in ('none', 'refused')).moderation_state = 'pending'

    def action_approve(self):
        self.write({'moderation_state': 'approved', 'visibility': 'public'})

    def action_refuse(self):
        self.write({'moderation_state': 'refused', 'visibility': 'private'})
