/**
 * Icônes de l'interface : traits simples en SVG, dessinés pour OpenTricot,
 * qui prennent la couleur du texte (`currentColor`) et restent nettes à
 * toutes les tailles. Toujours accompagnées d'un libellé (visible ou
 * `aria-label`) : l'icône seule ne porte jamais le sens.
 */

const PATHS = {
  // Accueil : une maison.
  home: '<path d="M4 11.5 12 5l8 6.5"/><path d="M6.5 10v9h11v-9"/><path d="M10 19v-5h4v5"/>',
  // Suivi : une aiguille qui avance (flèche dans une maille).
  follow: '<circle cx="12" cy="12" r="8"/><path d="M10 8.5 14 12l-4 3.5"/>',
  // Explications : des lignes de texte.
  text: '<path d="M5 7h14"/><path d="M5 11h14"/><path d="M5 15h10"/><path d="M5 19h7"/>',
  // Diagramme : une grille de mailles.
  grid: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16"/>',
  // Éditeur : un crayon.
  pencil: '<path d="M15.5 5.5l3 3L9 18H6v-3z"/><path d="M13.5 7.5l3 3"/>',
  // Bibliothèque : des livres sur une étagère.
  library: '<path d="M5 4h3v16H5z"/><path d="M10 4h3v16h-3z"/><path d="m15.2 5.2 2.9-.8 3.4 15.4-2.9.8z"/><path d="M3 20h18"/>',
  // PDF : une imprimante.
  print: '<path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="7" rx="2"/><path d="M7 14h10v6H7z"/>',
  // Compte : une silhouette.
  user: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.6-3.9 3.4-6 7-6s6.4 2.1 7 6"/>',
  // Fermer : une croix.
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  // Compte synchronisé : un nuage.
  cloud: '<path d="M7.5 18h9a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 6.6 11.3 3.4 3.4 0 0 0 7.5 18z"/>',
  // Thème : lune et soleil.
  moon: '<path d="M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5z"/>',
  sun: '<circle cx="12" cy="12" r="3.6"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, className = 'icon'): SVGSVGElement {
  const wrapper = document.createElement('span');
  wrapper.innerHTML =
    `<svg class="${className}" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" ` +
    `stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${PATHS[name]}</svg>`;
  return wrapper.firstElementChild as SVGSVGElement;
}
