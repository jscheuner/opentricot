from odoo import api, fields, models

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
    image = fields.Image('Photo', max_width=1024, max_height=1024)
    projet_ids = fields.One2many('tricot.projet', 'pattern_id', 'Projets')
    projet_count = fields.Integer('Nombre de projets', compute='_compute_projet_count')

    _owner_pattern_uid_uniq = models.Constraint(
        'unique (owner_id, pattern_uid)', "Ce modèle est déjà enregistré pour cet utilisateur.")

    @api.depends('projet_ids')
    def _compute_projet_count(self):
        for pattern in self:
            pattern.projet_count = len(pattern.projet_ids)

    def action_submit_moderation(self):
        self.filtered(lambda p: p.moderation_state in ('none', 'refused')).moderation_state = 'pending'

    def action_approve(self):
        self.write({'moderation_state': 'approved', 'visibility': 'public'})

    def action_refuse(self):
        self.write({'moderation_state': 'refused', 'visibility': 'private'})
