# Contributing to sigmx

Thanks for helping. This page covers the setup, the rules the test suite enforces, and what a pull request needs.

## Setup

```bash
npm install
npm run build        # one ESM module per source file plus .d.ts and standalone bundles
npm test             # builds, then runs the unit, DOM and audit layers
```

Run the test layer you are working in.

| command | covers |
|---|---|
| `npm run test:unit` | the reactive graph, store, compiler, precompiler, scanner, `sigmx/server` and the helper libraries, with no DOM |
| `npm run test:dom` | every plugin, the morph, the request client with a mocked `fetch`, and the runtime, under happy-dom |
| `npm run test:audit` | the feature audit: `tests/audit/probes.mjs` against the built `dist`, with `tests/audit/features.test.mjs` pinning which probes must pass and which are flagged as removed |
| `npm run test:browser` | Playwright in headless Chromium for what a simulated DOM cannot do (needs `npx playwright install chromium` once) |
| `npm run test:sdks` | the Astro integration, the Hono middleware and the EmDash package (its sandbox suite is `npm --prefix sdks/emdash run test:sandbox`) |

`npm run test:all` runs the five layers above. `npm run check` type-checks, `npm run lint` runs Biome and `npm run format` fixes formatting: two-space indentation, single quotes, semicolons, trailing commas, run from the repository root. `npm run dev` starts the dev server the browser layer uses (`http://localhost:8765`).

### Browser regression checks

The browser job runs Chromium, Firefox and WebKit. To reproduce it locally, build first and run the following commands.

```bash
npx playwright install chromium firefox webkit
SIGMX_CROSS_BROWSER=1 npm run test:browser
```

- The [browser scenario map](tests/browser/compat/README.md) lists Sigmx behaviors and the tests that cover them. Run `SIGMX_CROSS_BROWSER=1 npm run test:browser -- compat/ --retries=0` for the compatibility scenarios.
- After building the docs site as in the [website CI job](.github/workflows/ci.yml), run `SIGMX_CROSS_BROWSER=1 npm run test:website -- --retries=0`. Python 3 serves the built Astro examples on loopback.
- To run the same suite against Twig too, export `SIGMX_UI_FIXTURES=$(mktemp -d)` **before** building the site and keep it set for the test run. Follow the “Render Twig previews and check initial form values” step in CI between build and test. PHP renders each Twig template with the exact props used by Astro. The Twig projects serve the substituted preview from the temporary directory with the same built scripts and styles. This mode also exercises [multilingual inputs and form actions](tests/website/variants.json) in both templates without changing the published demos. Use `--project=twig-chromium` to isolate a failure.
- `npm run test:browser -- bundles.spec` checks a shared reactive sequence against expected output in six builds. It covers an unmangled source build, both modular entries, both minified bundles and an automatically selected plugin set with precompiled expressions and no fallback.
- `npm run test:browser -- accessibility.spec` exercises the shipped standalone with a keyboard, checks form labels, focus, status updates and reduced motion, and runs axe-core on a closed and expanded form. Chromium also checks the native accessibility tree. For interaction changes, verify announcements with a screen reader as well.
- After building the Vite, Astro, Hono and Express apps against this checkout as in the [examples CI job](.github/workflows/ci.yml), run `SIGMX_CROSS_BROWSER=1 npm run test:examples -- --workers=3 --retries=0`. The tests use the production builds and verify Astro with runtime code generation disabled.
- To test the styled Express example against this checkout, run `npm run build`, then `(cd examples/express && npm ci && npm install --no-save ../.. && npm run build)` and `SIGMX_CROSS_BROWSER=1 npm run test:express`. The tests use the real server, a pinned local Tailwind script and system fonts. They check keyboard submission, focus, live results, streamed progress and axe findings before and after updates.
- `npm run test:browser -- performance.spec --workers=1` checks DOM writes, ID reads, row identity, scroll position and signal updates. The list cases count moved rows separately from insertions and deletions. The signal cases check which rows changed when a selection moves. Chromium counts layout passes across eight rotations of 500 rows. The median time is diagnostic. Compare runs on the same machine and browser. Avoid elapsed-time assertions on shared CI runners.

### Coverage and generated checks

- After a build, `npm run test:package` packs the current output and installs the tarball offline in a temporary project. It checks the CLI, registry sources, browser files, exported modules and strict TypeScript declarations on Node 20 and 22 in CI. It compares the installed JavaScript exports with the value names in each TypeScript namespace. The one intentional difference is the internal `watchSelect` helper shared by two patch modules.
- After building all three SDKs on Node 22, `npm run test:package -- --sdks` installs the four local tarballs together. It also runs each SDK’s prepack script in a temporary copy containing obsolete JavaScript and declaration files, then compares the file list and npm integrity value to the installed tarball. Only the host frameworks come from the SDKs' existing installs. This checks shared runtime identity, integration setup, signal event encoding and serving the installed client. The check reports Astro and unstorage declaration errors separately only when a second compilation with framework imports alone reproduces the same diagnostics. All other errors fail the check.

- `npm run test:coverage` builds and runs the unit, DOM and audit suites on Node 22. CI checks 100% line, branch and function coverage of the emitted JS modules, including the registry, CLI and server helpers. The coverage command first checks the reporter on small fixture packages, including a miss that rounds to 100.00%. The reporter rejects empty builds and missing executable `.js`, `.mjs` or `.cjs` modules. Type-only files have no executable code. Playwright exercises the two minified bundles separately. After building the SDKs with `npm run build:sdks`, run `npm run test:coverage:sdks` to check the same thresholds separately for Astro, Hono and EmDash.
- Run [Generated checks](.github/workflows/generated.yml) on demand. Choose 120 seconds for a quick check or **600 seconds for a release candidate**. To run the ten-minute stress test locally after a build with all three browsers installed, use `SIGMX_CROSS_BROWSER=1 SIGMX_BROWSER_CYCLES=10000 SIGMX_SOAK_SECONDS=600 npm run test:browser -- endurance.spec --workers=3 --retries=0`. The engines run in parallel. With no duration set, the normal browser suite runs only the initial burst.
- After the initial burst, each engine runs batches of 100 cycles back to back, yielding to browser tasks between batches. A batch earns at most one second toward the target. The cycle count depends on the machine. All engines check for detached handlers, stale subscriptions and uncancelled timeouts, intervals and animation frames. A second runtime stays mounted to catch updates from retired rows. Each batch also exercises form edits, modal dismissal by server patch, reset and removal in both standalone bundles. Chromium checks post-GC document, node and listener counts.
- The report compares the requested stress duration (`stressSeconds`) with elapsed time after the burst (`elapsedMs`). Sampling happens every ten seconds and after any shorter final interval. Check `overrunMs` for large gaps and `totalOverrunMs` for overall overhead. For runs of at least 120 seconds, the workflow summarizes median milliseconds per cycle and Chromium heap usage by quarter. Timings and heap sizes are diagnostic. Add `--reporter=html` to keep the JSON attachment locally. The manual workflow retains the report for 14 days.
- After a build, `npm run test:generated` runs the fixed-seed fast-check properties. Override `SIGMX_SEED`, `SIGMX_RUNS`, `SIGMX_SEQUENCES` and `SIGMX_CYCLES` for larger runs. The manual workflow uses the run number as the seed and runs 180,000 generated cases across nine properties, 10,000 lifecycle sequences and 10,000 mount cycles.
- To replay a failure use the reported seed and shrink path with the failing test alone, for example `SIGMX_SEED=42 SIGMX_PATH=3:1 node --test --test-name-pattern='batched merge' tests/unit/properties.test.mjs`. Keep a small regression test for each confirmed defect.
- After a build on Node 22, `npm run test:mutation` downloads the pinned Stryker runner on demand. It mutates the emitted store, reactive core, object and path helpers, scheduling helpers and the beginning of the SSE reader, including the block parser and cancellation before dispatch. To focus on the store, run `npm run test:mutation -- --mutate dist/kernel/state.js`. Review `test-results/mutation.json` and recheck the SSE line range when editing the parser.
- The core run on Node 22.23.4 killed 645 of 671 mutations, with seven timeouts and 19 survivors. Rerunning the four mutations on the array membership cache check with one worker and a 12-second timeout killed all four, including the one that had timed out. Matching the results by source, location, operator and replacement gives 646 killed, six timeouts and 19 survivors. The remaining timeouts disable the effect loop guard or prevent parent-path traversal from finishing. Stryker counts timeouts as detected (97.17%). The store alone killed 339 of 356 with three timeouts after the rerun.
- Review new survivors whenever the implementation or test command changes. The 19 remaining changes fell into these groups.
  - Two reverse version counters, which readers compare only for equality. The SSE regex already matches at position zero, and a nonnumeric default argument to `toMs` gives the same fallback as an empty list.
  - Four store changes do extra work by tracking scalar paths for array updates or walking past an existing namespace. Another four rely on store invariants. Cutting a string at zero already returns an empty prefix, linked children have parents, dropping a missing leaf does nothing and `set` already removes null values.
  - Five change redundant guards. The object and array checks exclude primitives, boxed primitives have distinct prototypes in `isPlain` and the length comparison runs only for unequal lengths.
  - Two remove optional chaining during traversal. The assumptions here are ordinary data properties that stay present during enumeration and filters and computed getters that leave the store intact while taking a snapshot. Revisit these if supporting proxies with changing descriptors or reads that mutate the store.
- Run `npm run test:mutation -- stryker.forms.config.mjs` after building to mutate the mask and two-way binding modules. The focused suite uses happy-dom. Keep the Playwright checks for native file selections, IME, radio groups and reset timing. Inspect `test-results/forms-mutation.json` and separate timeouts from assertion failures. When checking reported errors, compare their messages or codes so a failure does not try to format a whole DOM tree.
- The form suite killed 326 of 332 mutations, up from 255. Three mask mutations timed out after breaking loop termination. Stryker counts them as detected (99.10%). Three survived. One changes the initial mask before the first effect overwrites it. One removes optional chaining on the file list when resetting a file input. One inserts Stryker's own placeholder into the fallback set for a non-array multi-select signal. That last change only affects an option with the exact placeholder value.
- To check build-time plugin selection separately, run `npm run test:mutation -- stryker.scan.config.mjs` after building. Inspect `test-results/scan-mutation.json`. The scanner tests killed 176 of 187 mutations (94.12%) with no timeouts. Six survivors relax metadata checks on built-ins that currently all export plugin objects. Two omit direct boost dependencies that its HTTP actions also include. Two relax quote stripping for argument names that are already valid identifiers. One adds an unknown default export that selection ignores.
- Before a release, repeat the generated runs with fresh seeds, review the race and cleanup cases and compare performance on the same machine. Record the ten-minute stress results and the manual screen reader checks separately.

### Stream proof

For changes to [SSE framing](src/lib/sse.ts), install Lean via elan and run `npm run test:lean` on Node 22. Elan reads the pinned version from `proofs/lean-toolchain`. The command rebuilds Sigmx and checks [the model](proofs/Stream.lean) and [the production reader](proofs/check.mjs) together. The [stream workflow](.github/workflows/lean.yml) runs on relevant pull requests and on demand.

The model starts with decoded characters. Keep the whole-input specification independent of the streaming implementation. When changing framing, check the theorem against the intended behaviour and preserve any failing byte sequences as regression tests. See the [testing guide](website/src/content/docs/docs/guides/testing.md#the-lean-proof) for the proof boundary.

### Screen reader release check

Serve the built docs with `python3 -m http.server 8772 --bind 127.0.0.1 --directory website/dist/client`. Use a screen reader with a browser you support. Record the revision, OS, browser and reader versions, keys used and what you heard. Playwright checks the browser’s accessibility tree. Actual speech needs a listening pass.

- At [Toast](http://127.0.0.1:8772/ui/toast/), activate **Save changes** twice, waiting for speech to finish each time. Listen for one confirmation per activation. **Upload file** should announce the error without moving focus. Press Alt+T, wait longer than six seconds and check the focused dismiss button still identifies the error. Dismiss the remaining messages and check focus returns to the initiating control.
- At [Combobox](http://127.0.0.1:8772/ui/combobox/), focus **City** and press Up then Down. Listen for Vienna then Amsterdam while focus stays on the field. Type `ber`, press Down and Enter, and check that Berlin is selected.
- At [Dialog](http://127.0.0.1:8772/ui/dialog/), open **Delete project**. Check the title, description and initially focused cancel button. Confirm background controls are unavailable while the modal is open and Escape returns to the opener.

## Where things live

```
src/kernel/      the reactive graph, store, expression compiler and runtime (no plugins)
src/plugins/     directives/, functions/ and server-events/, one file per plugin
src/presets/     minimal, essentials, all
src/server.ts    the Fetch-API server helpers
sdks/            @sigmx/astro, @sigmx/emdash, @sigmx/hono
tests/           unit/, dom/, audit/, browser/
website/         the documentation site (Astro and Tailwind CSS)
```

Every file under `src/plugins` needs a DOM test of the same name under `tests/dom/directives`, `tests/dom/functions` or `tests/dom/server-events`; `tests/dom/every-plugin.test.mjs` fails when one is missing. The DOM helper in `tests/dom/helpers.mjs` creates an instance, collects everything reported through `onError` and tears down after each test; `mockFetch` and the response builders cover the request client.

## Writing a plugin

- A plugin is a plain object built with `attribute()`, `action()` or `handler()` from the kernel (the built-ins use the compact constructors in `src/plugins/def.ts`). Values are plain data: no classes, no closures over module state.
- No module side effects. A plugin module only exports; nothing runs at import time, so `sideEffects` in `package.json` stays limited to the standalone and CLI entries and bundlers can drop what is not imported.
- Everything a plugin registers goes through its context (`listen`, `effect`, `cleanup`), so the runtime can tear it down when the element or attribute goes away.
- Plugin arguments are append-only: precompiled expression tables are keyed by source text, so a plugin that gains an argument must keep the existing ones in place.
- A directive whose value is text rather than an expression sets `literal: true`; the runtime gives it `__dynamic` for free.

- Errors thrown in client code are bare numeric codes (`throw error('14')`), with a comment saying what the code means. A new error takes the next free number and a row in the table in `website/src/content/docs/docs/guides/errors.md`.

Document the plugin on its page under `website/src/content/docs/plugins/directives/` (or `plugins/functions/`), with a `category` from the list in `website/src/lib/sections.ts`, with a live demo for each modifier.

## Sizes

After a change to `src`, run `npm --prefix website run sizes` from the repository root to rebuild the standalone bundles and update `website/src/data/sizes.json`. Review the Brotli figures in the README and release notes. CI runs `npm run size -- --check` after building. It checks the recorded names and uncompressed lengths for every bundle and plugin. Compressed lengths can vary between Node versions. There is no size cap. A change that costs bytes is weighed against what it buys, correctness first.

To judge a change before recording it, save a baseline first (`node scripts/size.mjs --json base.json`) and compare afterwards with `node scripts/size.mjs --compare base.json`. Brotli moves by twenty bytes or so with nothing but the order of the code, so read the raw and gzip columns alongside it. `npm run bench` times the reactive graph, the store, the compiler and (under happy-dom) mounting and morphing; `node scripts/bench.mjs --json base.json` and `--compare base.json` do the same before-and-after for speed, where differences under ten per cent are noise.

Before trying bundle-size rewrites, check [`docs/bundle-optimization.md`](docs/bundle-optimization.md) for measured experiments and the current standalone target.

After adding or removing a plugin in `src/presets/all.ts`, run `node scripts/tune-order.mjs 2000 --write`: the import order there decides the module order of the script-tag build, which brotli is sensitive to.

## Changelog

Behaviour changes, additions and removals go under "Unreleased" in `CHANGELOG.md`, in the same voice as the entries already there. A fix that changes an observable result is a changelog entry even when the old behaviour was a bug. Removals also get a `removed` flag on the matching probe in `tests/audit/features.test.mjs`.

## Original code only

sigmx is an independent implementation. Contributions must be your own code: nothing copied or adapted from Datastar, htmx, Alpine.js or any other library, whatever its licence. Documented behaviour and public wire formats may be matched for compatibility; the code that implements them is written here from scratch.

## Pull requests

- One change per pull request, with tests in the layer that can observe it.
- `npm run lint`, `npm run check` and `npm test` pass locally.
- The CHANGELOG entry is written and, if `src` changed, the sizes are recorded.
- British English in prose and documentation, and no mention of any product's paid tiers.

CI runs lint, type-check, every test layer, the size script, the SDK suites, the docs build and the example apps on each push and pull request.
