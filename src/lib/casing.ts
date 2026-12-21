export type CaseStyle = 'camel' | 'kebab' | 'snake' | 'pascal';

/** 'fooBar-baz' → 'foo bar baz': split on case changes and separators, lowercased, single-spaced. */
const words = (s: string): string =>
  (
    s
      .replace(/([a-z0-9])([A-Z])|([A-Z]+)([A-Z][a-z])/g, '$1$3 $2$4')
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  ).join(' ');

export const kebab = (s: string): string => words(s).replaceAll(' ', '-');
export const snake = (s: string): string => words(s).replaceAll(' ', '_');
export const camel = (s: string): string => words(s).replace(/ (.)/g, (_, c) => c.toUpperCase());
export const pascal = (s: string): string => camel(s).replace(/^./, (c) => c.toUpperCase());

const styles = { camel, kebab, snake, pascal };

/**
 * Recase a dotted path segment by segment so `user.first-name` becomes `user.firstName`. Leading
 * underscores survive (`_draft` stays `_draft`); an unknown style is an error.
 */
export const recase = (path: string, style: CaseStyle): string => {
  const f = styles[style];
  if (!f) throw new Error('3'); // unknown case style
  // Each segment from its first character that is not an underscore.
  return path.replace(/[^._][^.]*/g, f);
};
