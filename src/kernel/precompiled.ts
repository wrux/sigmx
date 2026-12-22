import type { Evaluator, ExpressionCompiler } from './contracts.js';

export type ExpressionTable = Record<string, (root: any, actions: any, el: any, evt: any, ...args: any[]) => any>;

// A leading space keeps argument-specific keys separate from all trimmed source keys.
export const expressionKey = (src: string, params: string[] = []): string =>
  params.length > 2 ? ` ${params.slice(2)}:${src.trim()}` : src.trim();

/**
 * Look expressions up in a table generated at build time (see `sigmx/precompile`). Table functions
 * take the root store proxy as `$`, exactly like runtime-compiled ones. Pass a `fallback` (for example
 * `runtimeExpressions(functionCompiler)`) for markup assembled at runtime; omit it and the runtime
 * compiler is not bundled at all.
 */
export const precompiled =
  (table: ExpressionTable, fallback?: ExpressionCompiler, onMiss?: (src: string) => void): ExpressionCompiler =>
  (src, params = []) => {
    // Older tables may predate appended arguments or use only the source as a key.
    for (let names = params; ; names = names.slice(0, -1)) {
      const key = expressionKey(src, names);
      if (Object.hasOwn(table, key)) {
        const fn = table[key];
        return ((store, actions, ...rest) => fn(store.$, actions, ...rest)) as Evaluator;
      }
      if (names.length <= 2) break;
      // A shorter entry cannot supply a referenced argument. Escaped identifiers
      // may spell the name without containing it literally.
      if (
        Object.hasOwn(table, Symbol.for('sigmx.args')) &&
        (src.includes(names[names.length - 1]) || src.includes('\\u'))
      )
        break;
    }
    onMiss?.(src);
    if (!fallback) throw new Error('6'); // expression not precompiled
    return fallback(src, params);
  };
