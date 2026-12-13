{
    'name': 'OpenTricot',
    'summary': "Sauvegarde et synchronisation des modèles et projets de tricot OpenTricot",
    'description': """
Backend optionnel d'OpenTricot (https://opentricot.org).

L'application OpenTricot fonctionne entièrement sans compte. Ce module
ajoute, pour qui le souhaite : sauvegarde en ligne des modèles .tricot,
synchronisation des projets (progression) entre appareils, et plus tard
une bibliothèque publique modérée.
""",
    'version': '20.0.0.1.0',
    'category': 'Productivity',
    'author': 'OpenTricot',
    'website': 'https://opentricot.org',
    'license': 'AGPL-3',
    'depends': ['base', 'mail', 'portal', 'auth_signup'],
    'data': [
        'security/tricot_security.xml',
        'security/ir.access.csv',
        'data/tricot_data.xml',
        'data/portal_entry_data.xml',
        'views/portal_templates.xml',
        'views/tricot_pattern_views.xml',
        'views/tricot_projet_views.xml',
        'views/tricot_menus.xml',
    ],
    'application': True,
    'installable': True,
}
