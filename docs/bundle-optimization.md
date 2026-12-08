# Standalone bundle optimisation findings

This is the working log for reducing the standalone builds. The default `dist/sigmx.standalone.js` now prioritizes a sub-10 KB first download; all 50 built-in plugins remain in the package, `sigmx/presets/all`, and the full `dist/sigmx.standalone.all.js` artifact. Record measured changes here so future work can avoid repeating unproductive experiments. These results are specific to the build and source revision noted below; rerun the current build before relying on any number.

## Measurement

- The revised goal is at most **10,000 Brotli bytes** for the default standalone bundle. A full 50-plugin standalone remains available alongside it.
- `dist/sigmx.standalone.js` bundles `src/standalone-compact.ts` (40 plugins); `dist/sigmx.standalone.all.js` bundles `src/standalone.ts` (all 50). Both are built by `npm run build` (`scripts/build.mjs`) with esbuild and Terser, choosing the smaller of Terser's default and tuned identifier alphabets.
- Measure the shipped file with `npm run size`. `npm run size -- --plugins` reports useful *isolated plugin deltas over core*, not how much each plugin contributes when composed with all other plugins.
- Brotli uses quality 11. Keep raw and gzip sizes too: code order and compressor interactions can make small Brotli-only changes noisy.
- Build success checks bundling and type compilation, but does not prove behavior. Run the relevant tests for any retained logic rewrite when verification is requested/appropriate.

## Current result

On 2026-12-07, the tracked baseline was **28,001 raw / 11,577 gzip / 10,536 Brotli bytes**. Later retained build and ordering changes brought the shipped artifact to **27,980 raw / 11,564 gzip / 10,484 Brotli bytes**. All 50 plugins remain in `src/presets/all.ts`. No tests were run during these size experiments.

In `src/kernel/compile.ts`, replacing two `out.trimEnd()` calls with whitespace-aware regex endings (`\\s*$`) saved **10 Brotli bytes** on the shipped artifact (**10,519 → 10,509**). A first attempt to cache one `trimEnd()` result made the bundle 13 bytes larger and was replaced by this version. The regexes see the same trailing whitespace-stripped text while avoiding two calls per token.

Two more compiler changes were measured on top of that result. Advancing the sticky-regex cursor by `m[0].length` instead of `re.lastIndex || i` saved 7 raw bytes and tied at **10,509 Brotli**; this is retained as a smaller equivalent update. Using `${params}|${src}` instead of `${params.join()}|${src}` for the compile-cache key saved **4 Brotli bytes** (**10,509 → 10,505**), since stringifying this string-array parameter list uses its comma-joined form. Replacing that template with `params + '|' + src` regressed to 10,527 Brotli bytes, so keep the template.

Renaming SSE parser state fields `id` and `retry` to private fields so esbuild could mangle them did not help. A complete one-character alias sweep scored **10,506 bytes** at best, one byte worse than the current 10,505-byte build, and the fields belong to the state shape of exported `parseBlock`; keep the original names and shape.

Further small logic probes from the 10,505-byte build were reverted: combining the compiler's two signal-token boundary regexes scored **10,511** (a no-group alternation scored 10,520); changing reactive dependency cleanup from `for...of` to `Map.forEach` scored **10,537**; and two direct-map rewrites of `parseAttr` modifiers scored **10,511** and **10,513**. Keep the existing forms unless a broader rewrite changes the compressor context.

In `queryString`, caching the encoded fallback measured **10,535**; parsing present values through a shared type branch measured **10,505**; `raw != null` measured **10,505**; and reversing the null/type guard order measured **10,506**. The strict null check and current type branch remain best.

Changing `bind`'s `String(v ?? '')` helper to `v == null ? '' : String(v)` measured **10,513**; the original nullish-coalescing form remains smaller.

In `applyElements`, iterating root attributes without destructuring measured **10,517**, and caching `nodes[0]` before the single-node morph check measured **10,507**. Both were reverted.

Reactive ownership/scheduler probes also regressed: replacing an effect's child `Set` with an array scored **10,543**, and using `depth` as the flush-in-progress sentinel scored **10,513**. The Set form keeps deduplication and compressor output is smaller; the separate `flushing` flag remains cheaper than encoding it into the depth counter.

Changing `this._dead || queue.add(this)` to an explicit `if (!this._dead) queue.add(this)` tied at **10,505 Brotli**; it was reverted to keep the current source form.

Aliasing `Object` to a local `O` in `runtime.ts` for its `create` and `assign` calls increased the shipped artifact to **10,522 Brotli**. The repeated native name compresses better than the added binding here; keep direct `Object` references.

Two `bind` logic probes also regressed: replacing checkbox-group array construction with direct `Set` mutation scored **10,511**, and hoisting `v.map(String)` out of the multi-select option loop scored **10,527**. These runtime micro-optimisations do not reduce the shipped Brotli artifact; retain the current source forms.

Inlining the bit-flag checks in the built-in `dir()` constructor instead of using the shared `rule()` helper scored **10,523**, 18 bytes worse. Keep the helper form.

Two alternate `dir()` flag encodings also regressed: deriving the forbidden mask with a shift measured **10,507**, and indexing a four-entry lookup table measured **10,512**. Keep the current `rule(flags, required, forbidden)` implementation.

One semantics-preserving rewrite in `src/plugins/server-events/morph.ts` changes construction of the kept-ID map from `flatMap` to `filter(...).map(...)`. Against the same baseline it measured **28,003 / 11,571 / 10,535**: +2 raw, -6 gzip, -1 Brotli. The current source contains this change. It is a real measured improvement, but only one byte toward the target; it still needs the relevant morph tests before being treated as fully verified.

Reordering four imports in `src/presets/all.ts` first saved four Brotli bytes: **10,535 → 10,531** (raw tied; gzip increased by two). A second deterministic search path (`--seed=99`, 500 moves) found another two bytes, yielding **10,529** (raw tied; gzip decreased by three from the preceding order). Plugin import order has no runtime side effects, and every import/export remains present. `scripts/tune-order.mjs` now scores both Terser mangle configurations used by `scripts/build.mjs` and chooses the smaller, so future order searches match the shipped artifact. The previous tuner measured only Terser's default names and could choose an order that did not improve the shipped bundle. Two other 500-move searches and a 1,000-move search from the first improved order found no further gains.

Esbuild's default mapping for 18 underscore-prefixed internal fields was searched by permuting its one-character names. A wider search allowed any unused one-character identifier. Mapping `_kids` to `$` saved one Brotli byte (**10,529 → 10,528**). Allowing names to be shared across disjoint object types saved four more bytes by mapping Computed's `_bad`/`_refresh` to `d`/`g`, shared with Effect's `_onError`/`_exec`; Effect's `_drop` then shared `r` with Signal's `_ver` (**10,528 → 10,523**). A coordinate search saved another four: Morph `_ignore` uses `e` like `_deps`, `_dirty` uses `f`, `_dispose` uses `n`, and Morph `_preserve` uses `s` like `_invalidate` (**10,523 → 10,519**). A second coordinate pass, retuning import order, and 500 pairwise proposals found no further change. After later compiler changes, a fresh collision-safe coordinate search found Morph `_keep` can share `t` with Signal `_v`, reducing the shipped result by one more byte (**10,505 → 10,504**). The attempted `_dispose` → `s` mapping was excluded because it collides with Effect `_invalidate`. These mappings are preserved in `scripts/private-mangle-cache.mjs` and used by the production build, size reporter and order tuner; if fields move onto the same object, their names must be made distinct again.

A new collision-safe search on the current source tried 300 random two-property mapping changes after `_keep → t`; none beat **10,504 bytes**.

A full-bundle marginal profile (one plugin omitted at a time in memory) ranked `applyElements` at 961 Brotli bytes, `bind` at 454, `boost` at 338, `animate` at 191, `queryString` at 169 and `mask` at 152. These are contextual deltas, not removable savings; the goal retains all plugins. In `applyElements`, splitting the swap-mode dispatch measured 10,515, a length check instead of `!nodes[1]` measured 10,507, and changing unused regex captures to non-capturing groups measured 10,529. All were reverted.

Caching `child.id` before `getElementById` in the full-document branch measured **10,543**; it is reverted. On the compiler, a generator for fallback bodies measured **10,539**, and compiling candidates directly without the intermediate array measured **10,522**. Both compiler forms were reverted. Testing 29 punctuation delimiters for the compile-cache key found the current `|` remains best at **10,504**.

## Experiments that did not improve the shipped Brotli size

The following were measured and reverted unless explicitly noted above. “Worse” means larger Brotli output than the baseline; local size differences are not a reason to remove behavior or options.

### Logic rewrites

- Compiler tokenizer changed to a character scanner: +56 bytes.
- Compiler fallback generation, direct compilation, and strict-body prefix variants: each +4 to +43 bytes.
- State `drop`/`put`/`mergeInto` batching rewrite: +50 bytes.
- Morph ID-map, ID-selector, and attribute-iteration rewrites: +10 to +18 bytes.
- Request form-body branch rewrite: tied at 10,536 bytes.
- Boost default-method rewrite: +5 bytes.
- Extracting a nullable-string plugin helper: +8 bytes; extracting `pathOf` across bind/ref/indicator: +26 bytes.
- Shared scheduling helper for interval/remove-me: +41 bytes; on-signal-patch path condition: +2 bytes.
- SSE parser accumulator, switch/direct parsing, shared pair handling, and empty-event defaults: +6 to +40 bytes.
- Bind branch, event-loop, and array-initialisation rewrites: +1 to +13 bytes.
- Runtime lifecycle disposer-set rewrite: +15 bytes.
- Two direct runtime contract-check rewrites produced 10,547 and 10,568 Brotli bytes, respectively, versus the 10,536 baseline.
- A direct `idsIn` loop in morphing produced 10,569 bytes. Keep-map `filter` + `map` is the only retained size improvement so far.
- Bind event registration split into two loops tied the pre-order-tuned 10,535-byte result.
- Reworking `toPredicate` into explicit include/exclude branches measured 10,540 and 10,561 bytes; a loop-based `expand` rewrite measured 10,541 bytes (current tuned baseline: 10,531).
- Replacing internal reactive boolean flags with `0`/`1` required changing the internal `stale` return type and produced 10,545 bytes. It was reverted.
- In `state.ts`, recursively removing descendants without nested `remove` batches measured 10,562 bytes. Creating a known-missing leaf directly instead of calling `define` measured 10,531, and inlining `remove` for a null assignment measured 10,538.
- A full store rewrite using one path map tagged with either `Signal` or `Set<string>` type-checked, but measured 10,530 bytes. The separate `leaves` and `kids` maps remain smaller.
- Terser's `booleans_as_integers`, with `attr` comparisons rewritten as `value === !0/!1`, produced 10,515 bytes. Terser folded those guards into loose numeric comparisons, changing results for values such as `"0"` and `"1"`; reject this candidate. A type-guard rewrite of the `attr` logic preserved those cases but made the combined build 10,545 bytes, also worse than the current 10,529.
- Request-client simplifications: defaulting a missing content type with `?? ''` measured 10,551 bytes, `|| ''` measured 10,531, and converting `Headers.get()` with `+ ''` measured 10,534. Caching `URL.href` measured 10,554. Replacing the submitter's nullish fallback with `||` tied at 10,529. None was retained.
- Consolidating the request client's HTML/JSON response dispatch into a computed event suffix measured 10,567 bytes. Hoisting its default path-filter regex measured 10,538 bytes against the pre-order-tuned 10,535 result; both were reverted.
- Aliasing `document` to `d` in the seven-use `apply-elements` handler increased the shipped bundle from 10,535 to 10,546 bytes. Repeated native names compress well enough here that the local binding cost more than it saved. `IntersectionObserver` appears once in the bundle and is not a viable alias candidate.

### Build and compressor changes

- Moving underscore-prefixed property mangling from esbuild to Terser made the bundle larger. Applying it in both places tied the baseline. The exact standalone comparison was 10,536 baseline, 10,618 with Terser property mangling, and 10,536 with both.
- Feeding unminified esbuild output to Terser, then mangling properties with Terser, measured 10,665 bytes; omitting property mangling measured 10,738. Esbuild syntax-only plus Terser measured 10,573; whitespace-only or identifier-only variants were larger. Keep esbuild's full minification before Terser.
- Terser compression passes 3 or 4 produced 10,579 bytes. Extra passes are not automatically better.
- On the current order, Terser passes 1 produced 10,569 bytes; passes 3–8 also produced 10,569. Passes 2 remains best at 10,529.
- Terser output with `format.semicolons: false` measured 10,568 bytes. `ascii_only`, `wrap_iife`, `webkit`, and `safari10` tied the 10,529-byte baseline.
- Terser `unsafe: true` measured 10,526 bytes at the current import order (three bytes smaller), but rewrote `String(value)` as `value + ''`, which throws for symbols; it also removes `new` from `Error` calls and rewrites template conversions. Reject it because it changes behavior for valid inputs.
- Individual Terser options tried included `reduce_funcs`, `reduce_vars`, `collapse_vars`, `inline`, `sequences`, `booleans`, `evaluate`, `conditionals`, and combinations; none beat the configured build. `unsafe_arrows`, `unsafe_methods`, `hoist_funs`, `hoist_props`, and `sequences: 200` also tied the baseline.
- Terser ECMA output targets 2020, 2021, and 2022 tied. Brotli text/generic modes tied; font mode was larger. Window size 15 was one byte worse, sizes 16–24 tied, and smaller windows were worse.
- 250 nearby Terser identifier-alphabet mutations found no improvement. The old default-name-only import-order search found a 29-byte improvement in its own score, but that candidate was not applied because the score did not match production; the corrected tuner is now used instead.
- Literal-frequency inspection found only a few repeated longer runtime strings. Brotli already compresses them well; the measured `document` alias worsened output, so don’t add dictionary aliases without an exact shipped-bundle comparison.
- A local Zstandard comparison of the earlier standalone artifact measured **11,264 bytes** at levels 19 and 22, versus **10,520 bytes** with Brotli quality 11. Zstandard therefore did not help the Brotli-size target, and that artifact was also larger with Zstandard. Reconsider only if distribution requirements change to accept Zstandard and the target clients support it.

## Guidance for the next pass

1. Start from the current worktree and record a fresh comparison (`node scripts/size.mjs --json /tmp/sigmx-size-before.json`).
2. Prioritise shared engine paths or genuinely large combined paths. The isolated plugin report can mislead because request verbs share one client and several plugins share helpers.
3. Change one idea at a time, build, then compare raw/gzip/Brotli. Revert regressions before trying the next candidate.
4. Preserve public behavior and options. Do not treat removing capabilities listed in `website/src/content/docs/docs/tooling/bundle-sizes.mdx` as a valid path to this goal.
5. For a retained logic change, run the relevant test layer and record its result alongside the new size.

## Current rechecks (2026-12-07)

A codec sweep on the preceding 27,980-byte artifact measured Brotli at **10,504 bytes** and Zstandard at **12,856 bytes (level 1), 12,206 (3), 11,490 (9), 11,308 (15), and 11,245 (19)**. On the current artifact, Brotli is **10,498 bytes** and Zstandard level 19 is **11,246 bytes**. Zstandard is not a route to the 10 KB Brotli target.

A fresh Terser pass sweep on the current source confirmed Brotli sizes of **10,538 bytes (1 pass), 10,498 (2), and 10,563 (3–8)**. Keep two passes. The older mask and boost micro-rewrites measured 10,505–10,534 bytes against the preceding 10,504-byte build; none beat the current result.

An exhaustive one-property sweep of the private-name cache tested every unused one-character alias while rejecting collisions among fields on the same object shapes (Signal/Computed, Effect, and morph context). At the then-current alphabet, no candidate beat **10,504 Brotli bytes**. The first sweep omitted Effect's `_dispose` field from its collision model and suggested `_exec → n`; that mapping collides on Effect and is invalid, so it was discarded. The corrected sweep includes `_dispose` and found no improvement. Additional exact-bundle logic probes measured **10,510** for replacing the scheduler's boxed thrown error with a value plus flag; **10,506–10,519** for `applyElements` patch-condition, length-check, and document-head iteration rewrites; **10,528–10,541** for `parseAttr` colon/split variants; and **10,529** for rebuilding the DOM tree list with `unshift`. Keep the existing implementations.

Two `morph.ts` rewrites also failed to improve the bundle: using a CSS selector to exclude empty IDs (10,531 bytes) and replacing the entry-point `filter`/`map` with explicit map-building loops (10,536–10,538). Preserve the current ID handling and entry construction.

A current-source Terser-name alphabet search found two incremental savings without changing runtime code. A 500-swap search reduced **10,504 → 10,502**; a second 500-swap search from that result reduced **10,502 → 10,498**. The winning alphabet is now shared by `scripts/build.mjs` and `scripts/tune-order.mjs`. Exact `npm run build && npm run size` output confirms **27,980 raw / 11,549 gzip / 10,498 Brotli bytes** with the full standalone preset.

Further compressor tuning reduced the current result from 10,498 to **10,484** while preserving the build's safe transform set. Disabling Terser's `directives`, `loops`, and `lhs_constants` passes saved one byte at the time and is kept in both the production build and import-order tuner. With that configuration, import-order searches found **10,493** (300 moves), then **10,491** (500 moves, seed 99); the next 700-move search found no better result. A fresh 500-swap identifier alphabet search then reached **10,488**, followed by 3 bytes from a 700-swap search. The one-property alias sweep found `_dead → t`, saving one more byte to **10,484**. A follow-up exhaustive coordinate pass, 500 collision-safe pair proposals, another 700 alphabet swaps, and another 700 import-order moves found no further improvement.

The current esbuild metafile ranks shared runtime modules by retained minified bytes: `runtime.ts` 3,156, `state.ts` 2,756, `reactive.ts` 1,712, and `compile.ts` 1,393. These are raw contributions before Terser/Brotli, not marginal Brotli savings. In `state.ts`, iterating the child Sets directly while `remove` deletes the current child is safe because removal does not add siblings, but the combined rewrite measured **10,500 bytes** and was reverted. Replacing the namespace cleanup Set similarly measured 10,500; direct recursive removal without nested `remove` measured 10,506. Keep the current copy-based loops pending a broader rewrite with a real bundle win.

More current-source probes in `runtime.ts` measured **10,504–10,519 bytes** for mount guard ordering, disposer `forEach`, and mounted-map setup rewrites; sharing the prefix-array normalization helper measured 10,520, while `Array.isArray` normalization measured 10,516. In `lib/objects.ts`, replacing the null-prototype check, safe-key comparisons, or predicate helper measured **10,507–10,520 bytes**. None beats the 10,498-byte build.

In the shared request client, optional chaining for missing content-type headers tied at **10,498**; boolean `applying` state, reordered catch conditions, and shorter retry-delay callbacks measured **10,500–10,509**. Merging `o.headers` with object spread into default headers scored 10,492, but was rejected: `Headers` combines differently-cased duplicate keys instead of applying the current case-insensitive replacement behavior. Safer `Headers`-based defaulting measured 10,506–10,508. Keep the current caller-header loop unless a smaller implementation preserves case-insensitive overrides.

Alternate local pipelines were also compared against the 10,484-byte build. Rolldown 1.3.4 bundling/minification measured **10,722** Brotli bytes; adding Terser after its output measured **10,532**. OXC minification of esbuild output measured **10,635**. Keep esbuild plus Terser. Terser output ECMA targets 2020 through 2026 and `next` all tied at **10,484**. Numeric `inline` and `sequences` sweeps, plus selected safe pass toggles, found no smaller result.

Fresh SSE parser rewrites using `indexOf` plus slices for colon/space fields measured **10,545–10,573 bytes**, above the current baseline. In the shared timing helper, hoisting the repeated timer setup into one branch measured **10,503**; changing `toMs` candidate construction to optional spread or `concat` measured **10,499–10,504**. Keep the current parser and limiter until a broader rewrite beats 10,498.

A follow-up probe on 2026-12-07 rewrote `lib/casing.ts`'s boundary regex to use zero-width lookbehind/lookahead, and separately replaced `[0-9]` with `\\d`; these measured **10,504** and **10,492** Brotli bytes, respectively, versus **10,484**. Runtime tree traversal variants in `kernel/runtime.ts` measured **10,499–10,520**. An in-place strict-prefix loop in compiler fallback candidate generation measured **10,508**. None was kept. Keep the source forms above unless retested with a broader change.

## Optional-plugin packaging probe (2026-12-07)

All 50 built-ins are already separate modules under `src/plugins/`, re-exported by `src/plugins/index.ts` (`sigmx/plugins`) and the package wildcard exports. The standalone bundle alone forces every module into one file because `src/standalone.ts` imports `presets/all`. This means keeping 50 plugins available in the package does not require embedding all 50 in the script-tag artifact; an opt-in standalone preset can keep the full `all` preset available to bundlers while shipping a smaller default script.

Exact in-memory standalone measurements with the current production minifier, using the same tuned name order, show the trade-off: excluding the five HTTP verb plugins (`httpGet`, `httpPost`, `httpPut`, `httpPatch`, `httpDelete`) leaves 45 plugins and measures **9,565 Brotli bytes**; excluding the five verbs plus `websocket` leaves 44 and measures **9,243**. Excluding eleven less-common directives (`jsonSignals`, `onInterval`, `onIntersect`, `onRaf`, `onResize`, `matchMedia`, `scrollIntoView`, `customValidity`, `persist`, `queryString`, `replaceUrl`) leaves 39 plugins and measures **9,732**. Excluding nine small utility plugins (clipboard, fit, intl, peek, setAll, toggleAll, confirm, dispatch, websocket) leaves 41 and still measures **10,167**. Excluding only `animate` and `transition` leaves 48 and measures **10,249**. These are standalone measurements, not changes to the preset or package.

The measurements suggest that moving a whole shared feature module (especially the five HTTP verbs) is more effective than moving many small utilities. A viable product shape is to keep all 50 named exports and `presets/all` in the package, while giving the script-tag standalone a clearly named smaller default preset and an opt-in all-plugins build. That preserves access to all 50 without claiming that the smaller script itself contains every plugin. Review startup compatibility and the public meaning of “standalone” before changing the default artifact.

A follow-up subset search kept all five HTTP verb plugins in every candidate. Excluding the nine small, independently exported utilities (`clipboard`, `fit`, `intl`, `peek`, `setAll`, `toggleAll`, `confirm`, `dispatch`, `websocket`) left 41 plugins at **10,167 Brotli bytes**. Adding one more exclusion reached the target with 40 plugins: omit `animate` or `queryString` for **9,960**, or `mask` for **9,990**. Omitting `boost` instead measured **9,819**; omitting both `animate` and `transition` measured **9,916** with 39 plugins. HTTP requests remained available in each of these candidates. This only identifies size-feasible trade-offs; it does not establish which features users can spare. Keep the request verbs in any reduced default preset unless product requirements change.

A newer independent encoder was checked on 2026-12-07. Homebrew Brotli **1.2.1** at quality 11 produced **10,484 bytes** for each explicit LZ77 window from 20 through 24, the same as Node 22.15's Brotli **1.1.0** output. Its automatic-window setting produced 10,485. The build already uses Brotli's maximum quality; Node documents quality 11 as intended for offline/build-time compression. A different CLI therefore did not recover the remaining 484 bytes.

Compression Dictionary Transport remains a separate transport optimization for a browser that already has or later downloads a matching dictionary. It can reduce repeat-update downloads, but it does not make a self-contained, no-dictionary `.br` artifact smaller for first-time clients; it also requires server negotiation and is not yet a broadly available baseline browser feature. Keep the standalone artifact measured with standard Brotli.

## Shared Brotli dictionary probe (2026-12-07)

A real `dcb` payload was generated from the checked-in `HEAD` standalone file as the raw dictionary and the current worktree's standalone file as the response. The standard Brotli response was **10,485 bytes** with Brotli CLI 1.2.1; the dictionary-compressed Brotli body was **1,128 bytes**, or **1,164 bytes including RFC 9842's 36-byte `dcb` header** (fixed magic plus the dictionary SHA-256). Decompressing the body with the same dictionary reproduced the current standalone file byte-for-byte. This is an update-path measurement: it assumes the browser already cached the HEAD artifact as a dictionary. A first-time browser still needs ordinary Brotli at about 10.5 KB.

A production flow would serve a version's normal Brotli file with `Use-As-Dictionary` and suitable cache freshness, then on a later release negotiate `dcb` only when the request advertises both `dcb` and the matching `Available-Dictionary`; all other requests get ordinary Brotli or the existing fallback. The response cache key must vary on `Accept-Encoding` and `Available-Dictionary`. RFC 9842 specifies the 36-byte `dcb` framing and negotiation. The current probe used two near-identical local artifacts (28,001 vs 27,980 raw bytes), so **1,164 bytes is not a guarantee for a typical future release**; measure each release pair and keep standard Brotli available. The browser feature remains limited availability per MDN.

## Engine rewrite probes (2026-12-08)

Additional exact-bundle probes did not beat the **10,484-byte** baseline. Rewriting `createStore().merge()` to batch once and recurse through a local visitor measured **10,508**. In reactive `stale()`, direct Map-entry access measured **10,502**, key iteration plus `Map.get` measured **10,500**, and checking `_dirty` before `_refresh()` measured **10,510**. In `Computed._refresh()`, separate success/failure update branches measured **10,508**. In the compiler cache, returning a local compiled function rather than chaining `Map.set().get()` measured **10,507–10,508**. Caching the `snapshot()` path prefix measured **10,496–10,498**.

A `paths()` probe that snapshots only `leaves.keys()` and then reads `leaves.get(path)` scored **10,479**, but was rejected: the public filter callback can mutate the store, and the existing implementation snapshots each `[path, signal]` pair before calling that callback. Replacing `filter().map()` with a direct loop over live map entries scored **10,490** and also changes that mutation behavior. A direct loop over a snapshot of entries preserved that behavior but measured **10,519–10,522**. Keep the existing `paths()` implementation.

Local aliases for repeated native calls in the shared engine were also checked: aliasing both `Object.is` calls in `reactive.ts` measured **10,511**, aliasing the three `Array.isArray` calls in `state.ts` measured **10,507**, and doing both measured **10,510**. Brotli handles these native names better than the extra local bindings; keep the direct calls.

The esbuild JavaScript target was also swept for the standalone entry. Targets `es2015`, `es2018`, `es2020`, and `es2021` measured **11,129**, **10,904**, **10,573**, and **10,564** Brotli bytes. `es2022`, `es2023`, `es2024`, and `esnext` all measured **10,484**. Keep the existing `es2022` target.

## Fundamental engine rewrite assessment (2026-12-08)

The full unit/DOM/audit suite passed **388/388** after adding a regression test for computed and effect handling of `throw undefined`. A recursive expression-rewrite prototype that shares one source cursor instead of returning `[output, index]` tuples measured **10,492 Brotli bytes** versus the **10,484-byte** baseline, so it was not kept.

The store/path engine and reactive dependency engine are the only plausible areas for a genuinely structural rewrite. Both carry behavior that prevents a simple state-container replacement: the store supports reactive namespace enumeration, nested proxied array/object mutation, ordered patch coalescing, arbitrary custom filter callbacks, and computed leaf disposal; reactivity supports lazy computed values, suppressing downstream effects when a computed's value is unchanged, owned/root effects, error recovery, batching, and flush recovery after a thrown `undefined`. Existing tests cover the major contracts, with the new regression test covering the thrown-undefined case. Do not replace these algorithms until an alternative has a complete semantic prototype and a smaller full 50-plugin bundle.

The browser suite could not run because the Playwright Chromium executable is absent from the environment. After allowing its local test server, both browser cases failed at browser launch for that missing executable. SDK tests could not type-check because Astro, Hono, and the local `sigmx` package link are absent from the SDK dependency trees. These are environment prerequisites, not test failures caused by engine code; install/provide those dependencies before treating those suites as verified.

Two further structural prototypes were measured in memory: replacing the full-path leaf/namespace maps with a trie measured **10,604 bytes**, and moving dependency versions from tracker maps to signal subscriber maps measured **10,524 bytes**. Neither beat the 10,484-byte build; neither was applied. The new `throw undefined` regression is retained in `tests/unit/reactive.test.mjs`. On 2026-12-08, `npm test` passed **388/388** and `npm run check` passed. Browser tests remain unrun because Playwright's Chromium binary is missing; SDK checks remain unrun because their local development dependencies/package link are absent.

A shared proxy factory for both array and namespace proxies measured **10,547 bytes**, 63 bytes larger than the current build, so the separate handlers remain. This prototype preserved separate branches for namespace operations and array mutation traps; it was size-scored in memory and not applied.

A lazy computed with equality-based subscriber propagation was prototyped in memory. It replaced dependency-version maps and stale checks with dirty computed values plus a shared effect/computed queue. The best exact standalone result was **10,460 Brotli bytes** (the standard Terser name order was 10,486), above the current **10,484-byte** build. It was not applied. This confirms that removing version bookkeeping alone does not pay for the added queue and invalidation logic.

Follow-up engine probes on 2026-12-08: changing the array/object proxy wrapper to allocate one shared handler per leaf tied the current **10,484-byte** tuned output. Generating expression compile candidates lazily instead of building and mapping the full candidate array measured **10,501**. Reactive dependency-release variants measured **10,516** for `Map.forEach`, **10,494** for replacing the map during cleanup, and **10,487** for removing the initial empty-dependency check in `stale()`. None beats the baseline; keep the current implementations.

## Experimental behavior reductions (2026-12-08)

I tested several narrow behavior cuts while keeping all 50 plugins. Restricting attribute and server-event prefixes to one string instead of multiple prefixes tied the tuned baseline at **10,484 bytes**. Removing the frozen nested-object proxy safeguard measured **10,497**; removing the stateful-regex reset in object filters measured **10,497**. Combining single-prefix support with the frozen-object cut measured **10,467**, a 17-byte saving, while breaking the documented multi-prefix migration feature and the tested frozen-object read case. That trade is too large in behavior for 17 bytes, so none was applied.

A standalone-only specialization prototype that fixed store/compiler/error-handler defaults and single prefixes measured **10,517**. Calling `createRuntime` directly instead of `createSigmx` measured **10,583**. The current wrapper and general runtime code minify better; keep the generic call path until a specialization is substantially smaller.

## Compact standalone result (2026-12-08)

The default script-tag artifact now uses a 40-plugin preset: all five HTTP verbs, `queryString`, state, rendering, forms, morphing, and the other commonly shared directives stay included. It omits `animate`, `clipboard`, `fit`, `intl`, `peek`, `setAll`, `toggleAll`, `confirm`, `dispatch`, and `websocket`. The tuned shipped bundle measures **9,960 Brotli bytes** (26,450 raw / 10,936 gzip), below the 10,000-byte target. The original 50-plugin build remains available as `dist/sigmx.standalone.all.js` at **10,484 Brotli bytes**; all 50 plugin exports and `presets/all` remain in the package. The `sigmx/standalone` module also continues to create the full preset instance.

The compact preset's import order was then tuned against the production esbuild + Terser + Brotli pipeline. This moved the shipped default from **9,960 to 9,945 Brotli bytes** while retaining the same 40 plugins and behavior. It is now **55 bytes under** the 10,000-byte target.

## Runtime extraction review (2026-12-08)

Most code left in `kernel/runtime.ts` is plugin-host plumbing: parse and mount attributes, observe DOM changes, construct the shared context and clean up effects/listeners. Moving those lines to another module without making them optional changes organization, not bundle size, because every directive depends on them. The expression compiler is already separately selectable: `createRuntime({ expressions: precompiled(table) })` avoids runtime expression rewriting/compilation; the measured core drops from **4,370 to 3,713 Brotli bytes** in that configuration.

The plausible optional runtime capabilities are automatic DOM startup (`autoStart`), server-event prefix/handler routing (`eventPrefix`/`runtime.handle`), and the global `sigmx-signal-patch` event bridge (`store.onPatch` → `runtime.emit`). They have public API or documented behavior and are used by request/SSE and patch-listener plugins. To tree-shake them, they need a real opt-in capability boundary, not just new files. A `RuntimePlugin` install/dispose hook could provide that boundary, but adds framework API and lifecycle complexity; it should be prototyped and size-tested before changing the plugin contract. Keep promise error reporting and mount/unmount cleanup in the core for now: they protect all plugins and asynchronous work.

Expected result: extracting those services can make a deliberately smaller custom runtime, but will not reduce the compact or full standalone bundles while their presets include the same services. The current modular exports already let bundlers omit entire unused plugins; test only a new boundary that removes code from a real preset and preserves its documented behavior.
