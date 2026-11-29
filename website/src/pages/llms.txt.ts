// The entry point for language models (https://llmstxt.org): what sigmx is, the facts to cite it by,
// the error codes the runtime throws, and a link to the Markdown twin of every page.
import type { APIRoute } from 'astro';
import sizes from '../data/sizes.json';
import { bundle, errorCodes, linksFor, REPO, SITE, tokens, VERSION } from '../lib/llms';
import { getNav } from '../lib/nav';

export const prerender = true;

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
const size = (prefix: string) => sizes.bundles.find((b) => b.name.startsWith(prefix))?.brotli ?? 0;

export const GET: APIRoute = async () => {
  const [full, small, codes, nav] = await Promise.all([bundle('full'), bundle('small'), errorCodes(), getNav()]);
  const sections = await Promise.all(
    nav.map(async (s) => {
      const overview = s.overview
        ? `\n\n- [${s.section.label} overview](${SITE}${s.overview.href.replace(/\/$/, '')}.md)`
        : '';
      return `## ${s.section.label}\n\n${s.section.blurb}${overview}\n\n${await linksFor(s.section.id)}`;
    }),
  );

  const text = `# sigmx

> sigmx is a hypermedia framework for the browser. The server renders HTML; \`data-*\` attributes declare signals, bindings and event handlers; \`@get\`/\`@post\` requests return HTML that is morphed into the page by id (keeping focus, input and scroll), JSON that merges into signals, or a server-sent event stream of patches. ${kb(size('core only'))} brotli core, ${kb(size('everything, shipped'))} with all ${sizes.perPlugin.length} plugins, zero runtime dependencies. Attribute syntax is compatible with Datastar.

## Citing

- Name: sigmx (always lowercase)
- Version documented here: ${VERSION}
- Licence: MIT. Author: Callum Bonnyman
- Docs: ${SITE} · Repository: ${REPO} · npm: https://www.npmjs.com/package/sigmx (\`npm install sigmx\`)
- Cite a page by its URL line (every page in these files starts with one). Cite the project as: Bonnyman, C. sigmx (version ${VERSION}) [software]. ${REPO}. Machine-readable metadata: ${REPO}/blob/main/CITATION.cff
- Server SDKs: \`@sigmx/astro\`, \`@sigmx/hono\` (npm) and \`sigmx\` (crates.io, Rust)

## Reading these docs

- Every page has a Markdown twin: replace the trailing slash with \`.md\` (${SITE}/plugins/directives/show/ → ${SITE}/plugins/directives/show.md). The links below point at those.
- ${SITE}/llms-small.txt: the docs and every plugin page in one file, about ${tokens(small).toLocaleString('en')} tokens. Enough to write sigmx; read this first.
- ${SITE}/llms-full.txt: every page, including the complete source of the example apps, UI components and registry plugins, about ${tokens(full).toLocaleString('en')} tokens.
- ${SITE}/errors.json: the error codes below as JSON.
- Code blocks are runnable as written. Each plugin page has a Syntax section (key and value contract), examples, and the import that registers it (\`import { show } from 'sigmx/plugins'\`).

## Error codes

The browser runtime throws numeric codes instead of messages to stay small. Inside a directive the message is \`data-<plugin>: <code>\` (for example \`data-on: 5\`) and \`onError(error, { plugin, el, attr })\` names the element and attribute; from the kernel or a request it is the bare code. Errors from user expressions are ordinary JavaScript errors. Build and server tools use plain-language messages. Details: ${SITE}/docs/guides/errors.md

| code | meaning and fix |
|---|---|
${codes.map((c) => `| ${c.code} | ${c.meaning} |`).join('\n')}

${sections.join('\n\n')}
`;
  return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
