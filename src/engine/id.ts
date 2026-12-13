/**
 * Identifiants aléatoires.
 *
 * `crypto.randomUUID` n'existe que dans un contexte sécurisé : sur un simple
 * `http://` en réseau local, il manque. OpenTricot doit marcher quand même.
 */
export function randomId(): string {
  const api = globalThis.crypto;
  if (api?.randomUUID) return api.randomUUID();
  if (api?.getRandomValues) {
    const bytes = api.getRandomValues(new Uint8Array(16));
    return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
