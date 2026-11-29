// Turns the agent's plain-text reply into HTML on the server. Everything is escaped first, so the
// only markup that can come out is the handful of tags below: paragraphs, bullet and numbered lists,
// fenced code blocks, **bold** and `inline code`. It runs on every streamed word, so it must cope
// with half-finished text: an unclosed ** or ` stays literal, an unclosed ``` fence runs to the end.

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

const inline = (s: string) =>
  esc(s)
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');

export const formatReply = (text: string): string => {
  const out: string[] = [];
  const blocks = text.split(/^```[^\n]*\n?/m); // odd entries are inside a fence
  blocks.forEach((block, i) => {
    if (i % 2) {
      out.push(`<pre><code>${esc(block.replace(/\n$/, ''))}</code></pre>`);
      return;
    }
    for (const para of block.split(/\n{2,}/)) {
      const lines = para.split('\n').filter((l) => l.trim());
      if (!lines.length) continue;
      if (lines.every((l) => /^\s*[-*] /.test(l)))
        out.push(`<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*] /, ''))}</li>`).join('')}</ul>`);
      else if (lines.every((l) => /^\s*\d+\. /.test(l)))
        out.push(`<ol>${lines.map((l) => `<li>${inline(l.replace(/^\s*\d+\. /, ''))}</li>`).join('')}</ol>`);
      else out.push(`<p>${lines.map(inline).join('<br>')}</p>`);
    }
  });
  return out.join('');
};

/** The plain text of a user message, escaped, with its line breaks kept. */
export const formatPlain = (text: string): string => `<p>${esc(text).replace(/\n/g, '<br>')}</p>`;
