from odoo import fields, models


class TricotTag(models.Model):
    _name = 'tricot.tag'
    _description = 'Étiquette de modèle de tricot'
    _order = 'name'

    name = fields.Char('Nom', required=True, translate=True)
    color = fields.Integer('Couleur')

    _name_uniq = models.Constraint('unique (name)', "Cette étiquette existe déjà.")
