// Expression compiler. An attribute expression is rewritten once, `$name` → `$.name` and
// `@name(` → `__a.name(`, then compiled as a strict-mode function of `($, __a, el, evt, ...args)`
// where `$` is the store's root proxy. The build-time precompiler emits exactly the same bodies,
// so precompiled and runtime expressions behave identically.

import type { ExpressionCompiler } from './contracts.js';

export type Compiler = (params: string[], body: string) => (...args: any[]) => any;

/** Default compiler: `new Function`. Not usable under a strict CSP; see `cspCompiler`. */
export const functionCompiler: Compiler = (params, body) => Function(...params, body) as (...args: any[]) => any;

/** After these a `/` starts a regular expression rather than a division. */
const BEFORE_REGEX = /(^|[(,=:[!&|?{};+\-*%<>~^]|\b(?:return|typeof|case|in|of|do|else|void|delete|throw|new))\s*$/;
/**
 * One token of code: a string literal (copied), a comment (dropped), a signal, an action call,
 * a run of word characters, or any single character. Templates and regexes are read separately.
 */
const TOKEN =
  /(["'])(?:\\[\s\S]|(?!\1)[\s\S])*\1?|\/\/.*|\/\*(?:[\s\S]*?\*\/)?|\$[\p{ID_Start}_][\p{ID_Continue}$\u200c\u200d]*|@([\p{ID_Start}_$][\p{ID_Continue}$\u200c\u200d]*)\s*\(|\w+|[\s\S]/uy;
/** A regular expression literal: escapes and character classes may hold a `/`. */
const REGEX = /\/(?:\\[\s\S]|\[(?:\\[\s\S]|[^\\\]])*]?|[^\\/[])*\/?[A-Za-z]*/y;
/** Template text up to the next `${`, or the closing backtick. */
const TEXT = /(?:\\[\s\S]?|\$(?!\{)|[^`\\$])*/y;

/**
 * Tokenizer-based rewrite. Copies string literals, template text, and regular expressions verbatim,
 * drops comments, recurses into `${…}` holes, and rewrites signals and actions in code. In hole
 * mode it stops at the unmatched `}` and reports the index after it.
 */
const rewrite = (src: string, i: number, hole: boolean): [string, number] => {
  let out = '';
  let depth = 0;
  // TOKEN covers any character, TEXT allows an empty match, and REGEX starts on a slash.
  const read = (re: RegExp): string[] => {
    re.lastIndex = i;
    const m = re.exec(src) as RegExpExecArray;
    i += m[0].length;
    return m;
  };
  while (i < src.length) {
    const m = read(TOKEN);
    let t = m[0];
    if (t === '`') {
      t += read(TEXT)[0];
      while (src[i] === '$') {
        const [inner, j] = rewrite(src, i + 2, true);
        i = j;
        t += `\${${inner}}${read(TEXT)[0]}`;
      }
      if (src[i] !== '`') throw new SyntaxError('Unterminated template');
      t += '`';
      i++;
    } else if (t[1] && t[0] === '/') {
      if (t === '/*') throw new SyntaxError('Unterminated comment');
      // Line comments leave their terminator in the input. Block comments separate
      // tokens and count as a line break for automatic semicolon insertion.
      t = t[1] === '/' ? '' : /^.*$/.test(t) ? ' ' : '\n';
    } else if (t === '/' && BEFORE_REGEX.test(out)) {
      i--;
      t = read(REGEX)[0];
    } else if (hole && t === '{') depth++;
    else if (hole && t === '}' && !depth--) return [out, i];
    else if (m[2]) t = `__a.${m[2]}(`;
    // `obj.$x` is a member access and `a$b` one name, so both stay; `...$x` is a spread and is a signal.
    else if (t[0] === '$' && t[1] && !/[\p{ID_Continue}$\u200c\u200d]$/u.test(out) && !/(?<!\.\.)\.\s*$/.test(out))
      t = `$.${t.slice(1)}`;
    out += t;
  }
  return [out, i];
};

/** `$count + @fit($x)` → `$.count + __a.fit($.x)`; strings, template text and regexes untouched. */
export const transform = (src: string): string => rewrite(src, 0, false)[0];

/**
 * The strict-mode bodies to try, best first: the whole source as an expression, then each split at a
 * top-level-looking `;` from the end (statements followed by a returned value), then plain statements.
 * A split inside a string or bracket does not compile and the next candidate is tried.
 */
const candidates = (code: string): string[] => {
  const out = [`return(${code}\n)`];
  // Stop after a `;` at index 0: `lastIndexOf(';', -1)` searches from 0 and would find it again forever.
  for (let i = code.lastIndexOf(';'); i >= 0; i = i ? code.lastIndexOf(';', i - 1) : -1)
    out.push(`${code.slice(0, i)};return(${code.slice(i + 1)}\n)`);
  out.push(code);
  return out.map((b) => `"use strict";${b}`);
};

/**
 * Compile `src` with `compiler` as `($, __a, ...params) => any`, returning the body that compiled
 * together with the function. Shared by the runtime and the build-time precompiler.
 */
export const compileBody = (compiler: Compiler, src: string, params: string[]): [string, (...args: any[]) => any] => {
  let error: unknown;
  for (const body of candidates(transform(src.trim()))) {
    try {
      return [body, compiler(['$', '__a', ...params], body)];
    } catch (e) {
      error = e;
    }
  }
  throw error;
};

const caches = new WeakMap<Compiler, Map<string, (...args: any[]) => any>>();
const CACHE_LIMIT = 2000; // a long-lived page streaming unique expressions must not grow without bound

/** Compile with a per-compiler cache keyed by parameter names and source. */
export const compile = (compiler: Compiler, src: string, params: string[]): ((...args: any[]) => any) => {
  let cache = caches.get(compiler);
  if (!cache) {
    cache = new Map();
    caches.set(compiler, cache);
  }
  const key = `${params}|${src}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  return cache.set(key, compileBody(compiler, src, params)[1]).get(key) as (...args: any[]) => any;
};

/** The default pipeline: compile at runtime with `compiler` (`new Function` or the CSP compiler). */
export const runtimeExpressions =
  (compiler: Compiler): ExpressionCompiler =>
  (src, params) => {
    const fn = compile(compiler, src, params);
    return (store, actions, ...rest) => fn(store.$, actions, ...rest);
  };
