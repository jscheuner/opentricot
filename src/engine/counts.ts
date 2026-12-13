/**
 * Évaluation des nombres de mailles : constantes, valeurs par taille et
 * petites expressions arithmétiques (« 30 + 2*t »).
 *
 * L'évaluateur est volontairement minimal et sans `eval` : un fichier
 * `.tricot` peut venir de n'importe où, il ne doit jamais exécuter de code.
 */

import type { Count, Expr, SizeId } from './types.js';

export class ExprError extends Error {}

type Fn = (...args: number[]) => number;

const FUNCTIONS: Record<string, Fn> = {
  min: Math.min,
  max: Math.max,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  /** Arrondit au multiple de `m` le plus proche. */
  mult: (x, m) => Math.round(x / m) * m,
  /** Arrondit vers le haut au multiple de `m`. */
  multup: (x, m) => Math.ceil(x / m) * m,
};

type Token =
  | { t: 'num'; v: number }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string };

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
    } else if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j]!)) j++;
      const v = Number(src.slice(i, j));
      if (!Number.isFinite(v)) throw new ExprError(`Nombre invalide : ${src.slice(i, j)}`);
      tokens.push({ t: 'num', v });
      i = j;
    } else if (/[A-Za-zÀ-ÿ_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-zÀ-ÿ0-9_]/.test(src[j]!)) j++;
      tokens.push({ t: 'id', v: src.slice(i, j) });
      i = j;
    } else if ('+-*/%(),'.includes(c)) {
      tokens.push({ t: 'op', v: c });
      i++;
    } else {
      throw new ExprError(`Caractère inattendu « ${c} » dans « ${src} »`);
    }
  }
  return tokens;
}

/** Variables disponibles dans les expressions d'un modèle. */
export type Scope = Readonly<Record<string, number>>;

/**
 * Évalue une expression arithmétique.
 * Opérateurs : `+ - * / %`, parenthèses, moins unaire.
 * Fonctions : `min max abs round floor ceil mult multup`.
 */
export function evalExpr(src: string, scope: Scope = {}): number {
  const tokens = tokenize(src);
  let pos = 0;

  const peek = (): Token | undefined => tokens[pos];
  const eat = (v: string): boolean => {
    const tk = peek();
    if (tk && tk.t === 'op' && tk.v === v) {
      pos++;
      return true;
    }
    return false;
  };
  const expect = (v: string): void => {
    if (!eat(v)) throw new ExprError(`« ${v} » attendu dans « ${src} »`);
  };

  function primary(): number {
    const tk = peek();
    if (!tk) throw new ExprError(`Expression incomplète : « ${src} »`);
    if (eat('-')) return -primary();
    if (eat('+')) return primary();
    if (eat('(')) {
      const v = expression();
      expect(')');
      return v;
    }
    if (tk.t === 'num') {
      pos++;
      return tk.v;
    }
    if (tk.t === 'id') {
      pos++;
      const fn = FUNCTIONS[tk.v];
      if (fn && peek()?.t === 'op' && peek()!.v === '(') {
        expect('(');
        const args: number[] = [];
        if (!eat(')')) {
          do {
            args.push(expression());
          } while (eat(','));
          expect(')');
        }
        return fn(...args);
      }
      if (!(tk.v in scope)) {
        throw new ExprError(`Variable inconnue « ${tk.v} » dans « ${src} »`);
      }
      return scope[tk.v]!;
    }
    throw new ExprError(`Jeton inattendu dans « ${src} »`);
  }

  function term(): number {
    let left = primary();
    for (;;) {
      if (eat('*')) left *= primary();
      else if (eat('/')) left /= primary();
      else if (eat('%')) left %= primary();
      else return left;
    }
  }

  function expression(): number {
    let left = term();
    for (;;) {
      if (eat('+')) left += term();
      else if (eat('-')) left -= term();
      else return left;
    }
  }

  const value = expression();
  if (pos !== tokens.length) throw new ExprError(`Fin d'expression inattendue : « ${src} »`);
  if (!Number.isFinite(value)) throw new ExprError(`Résultat non fini : « ${src} »`);
  return value;
}

function isExpr(value: Count): value is Expr {
  return typeof value === 'object' && value !== null && typeof (value as Expr).expr === 'string';
}

/**
 * Résout un nombre de mailles pour une taille donnée.
 * Les objets `{ "s": 88, "xxl": 120 }` acceptent une clé `"*"` par défaut.
 */
export function resolveCount(value: Count | undefined, size: SizeId, scope: Scope = {}): number {
  if (value === undefined) return 1;
  if (typeof value === 'number') return value;
  if (isExpr(value)) return evalExpr(value.expr, scope);
  const bySize = value as Record<SizeId, number>;
  if (size in bySize) return bySize[size]!;
  if ('*' in bySize) return bySize['*']!;
  throw new ExprError(`Aucune valeur pour la taille « ${size} » (${Object.keys(bySize).join(', ')})`);
}

/** Variables du modèle résolues pour une taille. */
export function resolveVariables(
  variables: Record<string, Count> | undefined,
  size: SizeId,
): Record<string, number> {
  const scope: Record<string, number> = {};
  for (const [name, value] of Object.entries(variables ?? {})) {
    scope[name] = resolveCount(value, size, scope);
  }
  return scope;
}
