// Frontmatter descriptions use Markdown code spans; this renders just those, escaping the rest.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const inlineCode = (s = '') =>
  esc(s).replace(
    /`([^`]+)`/g,
    '<code class="rounded bg-raised px-1 py-px font-mono text-[0.86em] text-soft">$1</code>',
  );
