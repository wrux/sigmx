---
title: "Testing and development"
description: "How sigmx checks coverage, browser behaviour, accessibility and performance, and how to run the suites locally."
sidebar: { order: 13 }
---

## What the tests protect

The core and SDK suites require 100% line, branch and function coverage of the emitted JavaScript modules. That tells us which code ran. To check how it behaves, we also exercise the standalone builds and real interactions in Chromium, Firefox and WebKit.

| When this happens | What we check |
|---|---|
| The server moves a row while you type | The same field keeps focus, its draft and the selected text. Removed rows stop receiving events. |
| Back and Forward requests finish out of order | A late response cannot overwrite the current page. |
| A server replays 500 unchanged rows | A mutation observer sees zero writes. Updating a single label changes only its text node. |
| A keyboard user closes a dialog | Focus returns to the opener. The background becomes available again. |
| A site blocks dynamic code evaluation | Precompiled expressions still work under a strict Content Security Policy. |

See the [browser scenarios](https://github.com/wrux/sigmx/tree/main/tests/browser) or the [CI workflow](https://github.com/wrux/sigmx/blob/main/.github/workflows/ci.yml) for the assertions and commands.

## How we count tests

The homepage counts 916 core tests and 90 SDK tests. Each of the 796 browser scenarios counts once, even when it runs on all three engines. You can inspect the browser list with `npm run test:browser -- --list`.

The optional [extended run](https://github.com/wrux/sigmx/blob/main/.github/workflows/generated.yml) generates 20,000 inputs for each of nine properties. Those 180,000 cases use a seed so that failures can be reproduced. The workflow also exercises 10,000 sequences of actions such as mounting a component, cancelling a request and removing the component before the response arrives.

Mutation testing checks whether a deliberate change to the engine makes a test fail. In the [core mutation review](https://github.com/wrux/sigmx/blob/main/CONTRIBUTING.md#coverage-and-generated-checks), tests failed for 646 of 671 changes. Six more timed out. We reviewed the remaining 19 to identify equivalent behaviour and assumptions the tests rely on.

## Lean proofs

Lean checks mathematical models of three parts of sigmx. We also [run those models alongside the compiled TypeScript](https://github.com/wrux/sigmx/blob/main/proofs/check.mjs) on repeatable inputs. A theorem applies to every input satisfying its assumptions. The comparison can uncover mistakes in either implementation, but it only checks the inputs we run.

### Signal merges

Suppose a form already has a value for `user`. A default for `user.name` must leave that value alone. Conversely, if `user.name` already exists, a default for `user` must preserve the namespace and its children.

The [merge model](https://github.com/wrux/sigmx/blob/main/proofs/Merge.lean) represents each path as missing, a namespace or a numeric leaf. It assumes a leaf’s ancestors are namespaces. Lean checks that `ifMissing` preserves existing leaves, unrelated paths stay unchanged, and rejected paths have no effect. An ordinary valid write wins at its path after any sequence of earlier writes. Repeating that write or deletion has no further effect.

We compare 942 sequences with the compiled store after each operation, using nested objects, dotted keys and scoped merges. Empty path segments stay in the key because an empty scope means the root. The model covers individual leaf writes and removals. Arrays, computed leaves and empty object patches are outside its scope.

### Batches and effects

Consider a signal that goes from 0 to 1 and back to 0 in a batch. An effect reading it directly runs once at the end and sees 0. An effect reading only its computed parity sees no change and skips the run, provided nobody reads that computed value mid-batch.

The [reactive model](https://github.com/wrux/sigmx/blob/main/proofs/Reactive.lean) proves when a direct observer is queued and that disposal cancels queued work. It also proves that two pure computed branches joined downstream produce the same notification as one combined computation. For a single store path, replaying the reported patch gives the same final value as applying every write, including deletion.

We compare 2,048 sequences of nested batches with the runtime, checking intermediate silence, final notifications, patch contents and later writes after disposal. The model assumes natural numbers, fixed dependencies, pure computations and observers that do not write back. Dynamic dependencies, errors, reentrant writes and browser scheduling still need runtime tests.

### Event streams

A network read can end halfway through a line ending. Imagine one read ends in `data: hello\r` and the next starts with `\n`. Counting those characters as two line breaks would end the event too early.

We modelled two ways to read a finite stream in [Lean 4](https://github.com/wrux/sigmx/blob/main/proofs/Stream.lean). One takes the entire decoded text, normalises CR, LF and CRLF, then splits at blank lines. The other reads one chunk at a time, remembering a trailing CR and a pending newline. Both keep the final block at the end of the stream.

Lean checks two results for every finite input.

- `StreamModel.correct` shows that the incremental reader produces exactly the blocks specified by the whole-input reader.
- `StreamModel.chunk_invariant` shows that any two ways of splitting the same decoded text produce identical blocks in the same order. This includes empty chunks.

The proof covers the model after decoding. UTF-8 decoding, field parsing, cancellation and the TypeScript implementation remain outside the theorem. A [separate check](https://github.com/wrux/sigmx/blob/main/proofs/check.mjs) runs the compiled Sigmx reader on 2,896 byte chunkings, including cuts inside multibyte characters. It compares emitted events and final stream metadata with the model’s blocks processed through the same field parser.

### Reproduce the proofs

To reproduce the checks, install the repository dependencies and make Lean 4 available through elan. Run `npm run test:lean` from the repository root. The `proofs/lean-toolchain` file pins the version. Lean runs only during development and CI.

## Run the checks

Use Node 22 for coverage. From the repository root, install dependencies with `npm ci`, then run `npm test`. This builds sigmx and runs the unit, DOM and audit suites. After a build, you can run any of these suites separately.

| Command | What it checks |
|---|---|
| `npm run test:unit` | Reactive graph, store, compiler, precompiler, plugin scanner and server helpers |
| `npm run test:dom` | Plugins, DOM updates, mocked requests, mounting and teardown |
| `npm run test:audit` | Public API behavior, including checks that intentionally removed features stay removed |
| `npm run test:browser` | Browser interactions, accessibility, security, layout, streaming and the standalone bundles |
| `npm run test:sdks` | Astro, Hono and EmDash integrations. Run `npm ci` in each SDK directory first. |

`npm run test:all` combines `npm test`, the browser suite and the SDK suites. To compare public API behavior against another revision, use `npm run audit` for `main` or `npm run audit -- --ref v0.1.1` for a specific tag.

## Browser checks

The default browser is Chromium. To run the same projects as CI with retries disabled, install all three engines and run the suite from the repository root.

```bash
npx playwright install chromium firefox webkit
SIGMX_CROSS_BROWSER=1 npm run test:browser -- --retries=0
```

For a focused run, add a file name such as `navigation.spec.mjs` after `--`. A scenario run on three engines produces three results. Check the skipped cases as well as the pass count. For example, native input composition tests use a Chromium-specific interface.

The separate `test:website` and `test:examples` scripts exercise built pages and applications. See the [contributor guide](https://github.com/wrux/sigmx/blob/main/CONTRIBUTING.md) for build steps and the manual screen-reader checklist. Automated checks can inspect focus and accessibility information, but actual speech needs a listening pass.

## Coverage and generated cases

`npm run test:coverage` rebuilds sigmx and requires 100% line, branch and function coverage across the emitted JavaScript modules in the unit, DOM and audit suites. The reporter also checks for executable modules the tests never loaded. The two minified standalone bundles run separately in browsers. After `npm run build:sdks`, use `npm run test:coverage:sdks` to check the same thresholds in each SDK.

Use `npm run test:generated` to exercise stream boundaries, signals, DOM updates and lifecycle sequences with a repeatable seed. To reproduce a failure, run the failing property alone with the reported `SIGMX_SEED` and `SIGMX_PATH`. Keep a small regression test for any bug you confirm.

Pull requests also run mutation tests on selected modules. These deliberately change code to check whether an assertion fails. The **Generated checks** workflow runs on demand. Choose 120 seconds for a quick browser stress test or 600 seconds for a release candidate. The three browser engines run in parallel.

## Writing a DOM test

The DOM layer mirrors `src/plugins/`: every plugin source file has a test file of the same name under `tests/dom/directives`, `tests/dom/functions` or `tests/dom/server-events`, and a guard test fails when one is missing. Browser-only APIs (observers, `animate`, WebSocket, `CSS.supports`) use stubs in those tests. Verify native behavior in the browser suite.

The DOM layer is where most tests belong. Its helper (`tests/dom/helpers.mjs`) creates an instance observing a stage element, collects everything reported through `onError`, and tears it all down when the test ends:

```js
test('text renders a signal', async (t) => {
  const { $, render } = app(t);
  $.n = 1;
  const el = await render('<span data-text="$n"></span>');
  assert.equal(el.textContent, '1');
});
```

`mockFetch(t, handler)` replaces `fetch` for one test and records every request. `htmlResponse`, `jsonResponse`, `sseResponse` and `streamResponse` build the replies. Reach for the browser harness only when the behaviour depends on layout, animation or a real network stack.

## Development server

Run `npm run dev` to serve the repository at `http://localhost:8765`. Open `/tests/browser/index.html` for the in-page checks. The server also provides event-stream, JSON, HTML, form and WebSocket endpoints under `/api`.

[CI](https://github.com/wrux/sigmx/blob/main/.github/workflows/ci.yml) runs on pull requests, pushes to `main` and manual dispatch. Before submitting a change, use `npm run check` for types, `npm run lint` for style and `npm run size -- --check` after a build to verify the published size tables.
