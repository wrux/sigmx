---
title: Docs for language models
description: "llms.txt, llms-small.txt, llms-full.txt, a Markdown twin of every page and errors.json: the docs in the form a model reads fastest, and how to cite them."
sidebar: { order: 95, label: "For language models" }
---

sigmx expects most of its code to be written by language models, so the docs are published in a form they can read without a browser. Everything here is generated from the same source as these pages on every build, so it never drifts from them.

| URL | what it holds | when to read it |
|---|---|---|
| [`/llms.txt`](/llms.txt) | what sigmx is, citation facts, every error code, and a one-line link to every page | first, always; it is small |
| [`/llms-small.txt`](/llms-small.txt) | every page under Docs and Plugins as one Markdown file, without the section overviews and the pages about developing sigmx itself | to write sigmx: concepts, API, every directive and function |
| [`/llms-full.txt`](/llms-full.txt) | every page, with the complete source of each example app, UI component and registry plugin | to copy a whole pattern, or when the small file is not enough |
| `<page>.md` | one page as Markdown: drop the trailing slash and add `.md` | to read a single topic, such as [`/plugins/directives/show.md`](/plugins/directives/show.md) |
| [`/errors.json`](/errors.json) | the runtime error codes as `{ code: meaning }` | to explain an error such as `data-on: 5` |

`/llms.txt` gives the size of the two bundles in tokens, so an agent can decide which one fits its context.

## What changes in the Markdown

- Inline live demos become the HTML they render, in an `html` block that runs once the plugins it uses are registered. Larger demos built as Astro components appear as their source, under `Demo:`; their Tailwind classes are only styling.
- Example apps, UI components and registry pages include every source file they show, each under its path in the repository.
- Bundle-size tables and the cost line on each plugin page are filled in from the measured sizes.
- Links are absolute, and every page opens with `URL:`, its address on this site, so a passage quoted out of the file can still be traced back.
- Every HTML page also links its twin from `<head>`, as `<link rel="alternate" type="text/markdown">`, plus the site's `/llms.txt`.

## Error codes

The browser runtime throws bare numbers instead of messages to keep the client small; see [error handling](/docs/guides/errors/). The same table is at the top of `/llms.txt` and in `/errors.json`, so a model that sees `data-teleport: 14` can look it up without fetching anything else.

## Citing sigmx

Cite a page by the `URL:` line it opens with. Cite the project as:

> Bonnyman, C. *sigmx* (version 0.3.0) [software]. MIT licence. https://github.com/wrux/sigmx

taking the version from the `Version` line in `/llms.txt`, which always matches the published package. The repository has a `CITATION.cff` with the same details, which GitHub shows as "Cite this repository". The name is always written in lowercase: sigmx.
