// Expression compiler. An attribute expression is rewritten once, `$name` → `$.name` and
// `@name(` → `__a.name(`, then compiled as a strict-mode function of `($, __a, el, evt, ...args)`
// where `$` is the store's root proxy. The build-time precompiler emits exactly the same bodies,
// so precompiled and runtime expressions behave identically.

import type { ExpressionCompiler } from './contracts.js';

export type Compiler = (params: string[], body: string) => (...args: any[]) => any;

/** Default compiler: `new Function`. Not usable under a strict CSP; see `cspCompiler`. */
export const functionCompiler: Compiler = (params, body) => Function(...params, body) as (...args: any[]) => any;

const STATEMENT =
  /^\s*(?:if|else|for|while|do|switch|try|const|let|var|return|throw|debugger)(?![\\$\p{ID_Continue}\u200c\u200d])/u;
/** After these a `/` starts a regular expression rather than a division. */
const BEFORE_REGEX =
  /^(?:[(,=;:[!&|?{}+\-*%<>~^/]|\.\.\.|return|typeof|case|in|instanceof|of|do|else|void|delete|throw|new)?$/;
/** Keep updates, spreads and whole identifiers together so the previous token distinguishes division from a regex. */
const TOKEN =
  /(["'])(?:\\[\s\S]|(?!\1)[\s\S])*\1?|\/\/.*|\/\*(?:[\s\S]*?\*\/)?|@([\p{ID_Start}_$][\p{ID_Continue}$\u200c\u200d]*)\s*\(|\$([\p{ID_Start}_][\p{ID_Continue}$\u200c\u200d]*)|[\p{ID_Continue}$\u200c\u200d]+|\+\+|--|\.\.\.|[\s\S]/uy;
/** A regular expression literal: escapes and character classes may hold a `/`. */
const REGEX = /\/(?:\\[\s\S]|\[(?:\\[\s\S]|[^\\\]])*]?|[^\\/[])*\/?[A-Za-z]*/y;
/** Template text up to the next `${`, or the closing backtick. */
const TEXT = /(?:\\[\s\S]?|\$(?!\{)|[^`\\$])*/y;

/**
 * Tokenizer-based rewrite. Copies string literals, template text, and regular expressions verbatim,
 * drops comments, recurses into `${…}` holes, and rewrites signals and actions in code. In hole
 * mode it stops at the unmatched `}` and reports the index after it.
 */
const rewrite = (src: string, i: number, hole: boolean): [string, number, number, number] => {
  let out = '';
  let prev = '';
  let depth = 0;
  let next = 0;
  let start = 0;
  let end = 0;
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
    } else if (t === '/' && BEFORE_REGEX.test(prev)) {
      i--;
      t = read(REGEX)[0];
    } else if (t === '{' || t === '(') depth++;
    else if (t === '}' && hole && !depth) break;
    else if (t === ')' || t === '}') depth--;
    else if (m[2]) {
      depth++;
      t = `__a.${m[2]}(`;
    } else if (m[3] && prev !== '.') t = `$.${m[3]}`;
    out += t;
    if (t.trim()) {
      // Member names are values even when spelled like keywords. `of` can also be a variable.
      prev = m[2] ? '(' : prev === '.' || (t === 'of' && BEFORE_REGEX.test(prev)) ? 'id' : t;
      // Remember the final nonempty statement, ignoring nested and trailing semicolons.
      if (!depth && t === ';') next = out.length;
      else {
        start = next;
        end = out.length;
      }
    }
  }
  return [out, i, start, end];
};

/** `$count + @fit($x)` → `$.count + __a.fit($.x)`; strings, template text and regexes untouched. */
export const transform = (src: string): string => rewrite(src, 0, false)[0];

/**
 * Compile `src` with `compiler` as `($, __a, ...params) => any`, returning the body that compiled
 * together with the function. Shared by the runtime and the build-time precompiler.
 */
export const compileBody = (compiler: Compiler, src: string, params: string[]): [string, (...args: any[]) => any] => {
  const [code, , start, end] = rewrite(src.trim(), 0, false);
  const build = (text: string): [string, (...args: any[]) => any] => {
    const body = `"use strict";${text}`;
    return [body, compiler(['$', '__a', ...params], body)];
  };
  // A rejected script is observable under nonce CSP. Don't try to return a statement.
  const last = code.slice(start, end);
  if (!last || STATEMENT.test(last)) return build(code);
  try {
    return build(`${code.slice(0, start)}return(${last}\n)`);
  } catch {
    return build(code); // Other statement forms, e.g. a labelled block.
  }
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
