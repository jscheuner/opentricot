from odoo import fields, models


class TricotProjet(models.Model):
    """La progression d'une personne sur un modèle. Le modèle n'est jamais modifié
    par le suivi : position, compteurs et notes vivent ici, comme dans le projet local
    de l'application (format « tricot-project »)."""

    _name = 'tricot.projet'
    _description = 'Projet de tricot (progression)'
    _order = 'write_date desc'

    name = fields.Char('Nom', required=True)
    active = fields.Boolean(
        'Actif', default=True,
        help="Un projet supprimé depuis l'application est archivé, pour propager la suppression.")
    project_uid = fields.Char(
        'Identifiant du projet', required=True, index=True,
        help="Champ « id » du projet local, pour la synchronisation entre appareils.")
    user_id = fields.Many2one(
        'res.users', 'Tricoteuse / tricoteur', required=True, index=True,
        default=lambda self: self.env.user, ondelete='cascade')
    pattern_id = fields.Many2one('tricot.pattern', 'Modèle', ondelete='set null', index=True)
    pattern_title = fields.Char('Titre du modèle')
    size = fields.Char('Taille')
    data = fields.Json(
        'Données du projet',
        help="Projet complet tel qu'enregistré par l'application : position, compteurs, notes.")
    client_modified = fields.Char(
        'Modifié sur l\'appareil',
        help="Date « modified » du projet (ISO 8601), sert à résoudre les conflits : "
             "le dernier enregistrement gagne.")
    finished = fields.Boolean('Terminé')

    _project_uid_uniq = models.Constraint(
        'unique (user_id, project_uid)', "Ce projet est déjà enregistré pour cet utilisateur.")
