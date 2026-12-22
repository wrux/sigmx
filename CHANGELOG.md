# Changelog

## Unreleased

## 1.0.0 (2026-12-22)

**The first stable release of sigmx.** The [stability guide](https://sigmx.dev/docs/project/stability/) documents the public API, including attribute syntax, signal paths, browser events and the wire protocol. Breaking changes to those surfaces require a major version and a migration note.

Upgrade `sigmx` and whichever of `@sigmx/astro` and `@sigmx/hono` you use together. Both SDKs now require `sigmx@^1.0.0`. The EmDash integration remains unpublished.

The compact standalone contains 40 plugins in 13,493 bytes Brotli. The full standalone contains 50 plugins in 14,136 bytes Brotli. Lean proofs and comparisons with the compiled runtime run during development and CI and add no bytes to either bundle.

### Behaviour changes and fixes

- `data-boost` now respects the document’s base URL and default target. As with native forms, GET submissions replace the action’s query string and POST submissions keep it. Put parameters that should survive a GET submission in hidden inputs.

- When a morph removes `open` from a dialog, it now closes the dialog through the browser’s native API. A hidden modal can no longer block interaction with the page after that patch.

- Back and Forward now restore the right page when a morph replaces a `data-boost` container. Sibling and nested containers issue one history request per Sigmx instance.

- Named form controls no longer mask DOM methods during directive discovery, listener registration, cleanup, form submission or DOM patches. Signal objects now render as `[object Object]` during string conversion.

- The dialog plugin restores focus after a pointer opening when the browser leaves focus on the page body.

- URL-encoded forms now send file names and normalize line breaks like native UTF-8 forms. When a request selects another form, the original submit button no longer overrides validation or causes a `NotFoundError`.

- Patching inside a shadow root now restores keyboard focus when the browser moves an editor using `insertBefore`. Form controls named `getRootNode` or `contains` no longer interfere with this check.

- Clicks inside a menu in an open shadow root no longer trigger its `__outside` listener or consume `__once`.

- If a file read fails or is aborted, `data-bind` now clears the current selection's signal to `[]` and calls `onError` once. A zero-byte file still succeeds. Late failures from old selections are ignored.

- The announce plugin now delivers live updates to the focused modal inside open shadow roots, including when a nested dialog opens while a message is pending.

- A reset button or `form.reset()` now resynchronizes bound signals with the form, including checkbox groups, external controls and cleared files. Cancelled resets leave signals alone.

- A server patch that clamps a slider or switches a field between text and number now updates its bound signal even when the default value stays the same.

- Masks consume emoji literals correctly and avoid recursive input events when the browser strips a separator or whitespace.

- `data-mask` waits for IME composition to finish before formatting input, even if a dynamic pattern changes mid-composition.

- Disclosure menus respect focus changes and teardown during opening. A server patch that closes or removes a panel before the scheduled focus move also clears the trigger’s expanded state.

- Division after `$count++`, `$count--` or a property such as `item.in` now resolves signal and action operands. Regular expression literals used as divisors keep their original text.

- Trailing semicolons preserve expression values. The compiler skips semicolons inside literals and nested code, avoiding repeated compilation attempts and spurious syntax errors under nonce CSP.

- Expression comments now preserve token boundaries and JavaScript line breaks. An unterminated block comment rejects the expression before any of it runs.

- Dynamically inserted directives now trigger the configured fallback or report error 6 when a newly generated expression table lacks a required argument binding.

- Precompiled expressions keep directive arguments distinct when several directives use the same source text. Rebuild expression tables to pick up the fix. The new runtime still reads older tables.

- Precompiled expressions now match browser decoding of HTML named character references, including case-sensitive names, multi-code-point values and legacy forms without a semicolon.

- The CLI and Vite now honor `always` for explicitly mapped custom plugins whose metadata cannot be read, including re-exports and factory-created plugins.

- Auto mode selects custom plugins independently when their JavaScript export names match built-ins. Both can now ship together without duplicate imports.

- Auto mode discovers custom exports containing `$`, skips unused exports with names like `toString` and generates valid modules for plugins exported as `plugins` or `report`.

- Announcements skip CSS-hidden live regions. Inside a native modal on an inert page, announcements reuse the dialog’s live regions and disclosure keyboard navigation skips only inactive items.

- Astro, Hono and EmDash SDK builds clear obsolete JavaScript and declaration files before packaging.

- The dialog registry plugin releases its modal on teardown, restores the loading state for reinsertion and returns lost focus to the opener.

- Signal writes and removal patches ignore empty path segments. An empty key could previously clear the whole store.

- Failed event-stream reads now count toward the retry limit even when the response headers succeeded. Cancelling during an event also stops later blocks in the same chunk from advancing the resume ID.

- EmDash live streams combine edits that arrive during a slow render into one ordered follow-up batch and skip keep-alive comments while output is queued.

- Cancelling an SSE response before its producer starts now skips that work. Hono streams stop on request abort as well as response cancellation, and release outstanding sleeps and listeners when the stream ends.

- Hono's `serveClient` retries after a failed bundle read and includes the ETag and cache policy on 304 responses.

- TypeScript now rejects writes to computed values. Published declarations hide internal signal and morph fields renamed by the build.

- Select bindings follow server changes to `multiple` and direct patches to options and groups. Moving a selected option or group between fields updates both bindings. Multi-select updates convert each selected value once and write only the options that change.

- Pending file reads no longer overwrite newer selections or publish after a reset, rebind or unmount.

- Escape closes an open disclosure inside a modal without dismissing the dialog. Disclosures leave keyboard input alone during text composition and when a child control has handled the key.

- DOM patches respect focus moved to another control by a handler and restore keyboard focus inside open shadow roots after a fallback move.

- Scoped and dotted patches respect computed parents and preserve existing leaves under `ifMissing`, including for server updates.

- Array writes skip unchanged entries, preventing feedback loops when effects sort an ordered list. A failed truncation still reports removed rows. Frozen function entries retain their identity.

- Reordering nested arrays no longer rescans the entire list for each move. Restoring a directly assigned array signal discards stale row membership after detached edits.

- Edits to shared array rows now update every list that still contains them in the same store. Computed array views refresh without adding computed paths to patches.

- Scrollspy restores the current link after server patches and follows links and sections that appear, disappear or change targets.

- Scrollspy centers links in both text directions, respects reduced motion, reads page padding once per update and ignores late callbacks after teardown. Stickfit honors a zero gap and preserves inline `top` priority.

- Screen-reader announcements follow native modal transitions and live-region replacements during the delivery delay.

- Nested dialogs keep their own close controls and loading states. Scroll locks restore independent overflow settings and inline priorities. Focus can move to a non-editable error summary.

- Read-only effects and batches skip unnecessary flushes, preventing feedback loops when settled callbacks update the DOM. Failed batches and effects deliver pending writes, and a throwing listener no longer skips other callbacks or masks an earlier error.

- Teardown now batches changes so outgoing readers stop before computed values disappear. Removing an older binding leaves a newer computed value at the same path intact.
- Automatic plugin selection and precompilation now recognize uppercase HTML attributes. Precompilation accepts spaces around the equals sign and normalizes line endings and numeric character references like the browser.

- Disposed effects and computed values no longer subscribe again when nested code returns. A stopped effect cannot start a new child effect.

- Disclosure menus skip hidden and disabled items, and preserve native keyboard navigation in editable fields.

- Registry plugins now preserve focus after rapid disclosure navigation, ignore delayed close events on reopened dialogs and restore the previous scroll-lock gap.

- Mutating a removed array or row no longer emits obsolete signal patches. Editing a row retained across a list replacement now publishes the current list once, including after a spread copy.

- WebSockets stop applying patches as soon as they start closing, including during event dispatch. Closed sockets release their message handler and unmount callback.

- Decimal delays now work alongside modifier flags. For example, `__debounce.1.5s.leading` waits 1,500 ms after the last call.

- Repeated mutations now mount a directive once with its final expression. Initial rendering observes replacement content and skips discarded markup.
- Fixed cleanup during mount and after asynchronous work. One failing disposer no longer prevents other disposers from running. Reentrant throttles, debounces and frame callbacks now respect cancellation. Queued intersections respect unmount and `__once`.

- Boosted navigation ignores stale responses and skips history entries for cancelled, invalid or failed requests. Separate sigmx instances can fetch the same URL independently.
- Cancelled streams release readers, failed attempts release response bodies, and 304 responses finish without a retry. Form requests respect submitter validation and encoding overrides.

- Keyboard access now follows opening and closing panels immediately. Stale fade callbacks can no longer hide a reopened panel. Scrolling honours reduced motion.
- Attribute maps now remove stale keys, including ARIA states. Removing a style map restores inline values. Unchanged class and style maps skip redundant DOM writes.

- Fixed overlapping signal removals so removing a parent and a child always removes the whole parent.
- Fixed Astro builds from project paths containing spaces or non-ASCII characters.
- Made Hono live and fixed event framing consistent. Hono and EmDash now release pending timers or request listeners on disconnect and avoid echoing malformed request data.
- Hono now recognises mixed-case JSON media types.

- Fixed Unicode signal names, multilingual input bindings and fragment navigation. Invalid numeric HTML references no longer crash precompilation. Unterminated template literals now fail compilation.
- Kept stream values inside their event for CR, LF and CRLF in the server helpers. Reconnects now respect UTF-8 IDs, ID resets and ID-only blocks. Cancellation clears the pending retry timer.
- Isolated expression caches by compiler, restricted precompiled lookups to own entries, and applied reserved signal path checks consistently. Input parse errors no longer echo request data.
- Reduced DOM moves for individual keyed row promotions, demotions and swaps. Fixed early tracking events being dropped before the provider loads.

- Reduced DOM writes when filtering or rotating keyed lists. Replaying identical HTML skips the key lookup, and adding keyed rows avoids scanning every sibling for each insertion.
- Unchanged `data-text` and `data-html` bindings keep their rendered children across parent patches, including edits to controls inside them. Re-evaluating the same scalar result skips the redundant DOM write.
- Fixed keyboard access to closed `data-collapse` panels. They now become inert until opened. Motion directives check the current reduced-motion preference on each change and restore their state after a server patch.
- Fixed boolean `data-attr:aria-*` values. They now write `"true"` and `"false"`. Use `null` or `undefined` to remove an ARIA attribute.
- Batched scroll position reads during morphs so moving a long list avoids a separate browser layout for every row.
- Added: `@sigmx/emdash`, sigmx for [EmDash](https://github.com/emdash-cms/emdash) sites (not yet published).
  - The `@sigmx/astro` integration with an `exclude` option that keeps the client out of EmDash's admin.
  - `@sigmx/emdash/render` renders the theme's Astro components as patches: `componentPatch()`, `componentResponse()` and `renderComponent()`, through Astro's container API.
  - `@sigmx/emdash/live` updates open pages while content is edited. The `sigmx-live` native plugin (`sigmxLive()`) turns EmDash's content hooks into change notices, and `liveContent()` streams fresh markup to the pages that care, each render in a fresh EmDash request context.
  - `@sigmx/emdash/plugin` lets native and sandboxed plugin routes answer sigmx requests with one batch of events (`sigmxRoute()` and friends), since EmDash buffers plugin routes and refuses HTML from them. A sandboxed fixture plugin is tested through EmDash's production sandbox runner.
  - The docs page is [EmDash](https://sigmx.dev/docs/sdks/emdash/), and `examples/emdash` is a site that uses every part, with an end-to-end test that drives live updates through the admin API.
- Added: a `scroll-lock` registry plugin (`npx sigmx add scroll-lock`). `data-scroll-lock` keeps the page from scrolling behind an open modal `<dialog>`, a disclosure panel with `data-open`, or while an expression is truthy, padding `<body>` by the scrollbar's width so nothing shifts and counting locks so stacked overlays release only when the last one closes. The Dialog and Sheet UI components and the docs site's mobile menu use it.

## 0.3.0 (2026-11-29)

Released together: `sigmx` 0.3.0, `@sigmx/astro` 0.3.0 and `@sigmx/hono` 0.3.0 (both SDKs now need `sigmx` ^0.3.0). Upgrading from 0.2: read the **Removed** and **Changed** entries below; the rest are fixes and additions.

**A measured size and correctness pass.** Every change below was made against a recorded baseline (`scripts/size.mjs --compare`, and the new `scripts/bench.mjs` for speed). The script-tag build with all 50 plugins is 10,536 bytes brotli (was 11,801) and 28,001 raw (was 32,257); the core is 4,375 (was 4,659) and 9,933 raw (was 10,891), 3,713 with precompiled expressions (was 3,910); the essentials preset is 8,429 (was 9,226) and the minimal preset 5,007 (was 5,255). That includes about 70 bytes paid for the fixes below. Terser, swc and oxc were compared on the script-tag build and land within 40 bytes of each other, and the terser options that looked like savings were tested against the whole suite with every module put through them: `booleans_as_integers` turns `false` into `0` in values pages see (`data-indicator`, `@dispatch`), and `unsafe_comps` only flips four comparisons and ends up 4 bytes larger, so the build pipeline is unchanged.

- Added: per-page expression tables for Astro. With `precompile` on, `@sigmx/astro` now gives every built page a table of its own after `astro build`: the expressions in that page's HTML, plus every expression that appears in source but on no built page (markup the server sends later). Before, every page downloaded every expression on the site. Each page links its table with `<link rel="modulepreload" data-sigmx-expressions>`, and the injected client creates the instance at once (so other scripts can still call `use()`) but mounts once the table has arrived. Reading the built HTML also catches expressions put together at render time, which the source scan cannot. Pages rendered on demand, and dev, load the whole-site table. On the sigmx website the client fell from 28.5 KB to 13.5 KB brotli, plus a 2–4 KB table per page. `precompile: { perPage: false }` restores the single table. The building block is `splitExpressionTables(pages, options)` in `sigmx/vite`, for other multi-page setups.
- Removed: three options that duplicated what an expression or a server helper already does (about 83 bytes brotli, and 13 more because the request client no longer needs its own JSON check). Three guards for misuse are gone too (about 56 bytes), with valid input unchanged: `@peek` takes a function only (`@peek(5)` throws instead of returning 5), `on-intersect__threshold.N` passes the percentage straight to the observer (outside 0–100 the observer's error is reported instead of the value being clamped), and `remove-me` removes at once when its value is not a delay instead of reporting error 15, which is retired. Namespace proxies also lose their `toJSON` hook: `JSON.stringify($)` gives the same result by walking the proxy (about 30 bytes). `patch-signals` only accepts JSON: a payload that is not JSON is an error instead of being run as a JavaScript object literal, so server text is never executed (every server helper and SDK already sends JSON). `@clipboard` takes only the text: the base64 second argument is gone; put awkward text in an element and copy its `textContent`. `@fit` takes only the five range arguments: clamp and round with `Math.min`, `Math.max` and `Math.round` around it. Each has a `removed` probe in the audit.
- Changed: errors raised by the client are a bare numeric code instead of a sentence: `data-on: 5` (was `needs a key`), `4` (was `unknown action @nope`), `1` (was `computed "total" is read-only`). The prefix with the attribute name and the `info` passed to `onError` (plugin, element, attribute) are unchanged; a failed request's reason stays on the `sigmx-fetch` `error` event. The codes are listed with their meaning and fix in the error-handling guide; the server helpers, Vite plugin, precompiler and CLI keep their messages. About 105 bytes brotli in the script-tag build.
- Changed: `collapse`, `transition` and `animate` share one motion helper. `collapse` animates height with the Web Animations API instead of a CSS transition and a settle timer, as `transition` already did for opacity; a reversal mid-animation starts from the current height. With a zero duration, or under `prefers-reduced-motion`, `collapse` and `transition` now settle synchronously (they used to settle on the next tick), and without the Web Animations API `collapse` switches instantly like `transition`.
- The script-tag build is also minified a second time with a variable-naming alphabet tuned for brotli, and the smaller of the two is shipped (about 15 bytes; names only).
- The modules of the script-tag build are ordered for brotli: `presets/all.ts` imports each plugin from its own module in a tuned order (about 85 bytes), and `node scripts/tune-order.mjs` searches for a better one when plugins change.
- Fixed: a directive or effect that read a computed while it was throwing never ran again. The computed now remembers what it threw, rethrows it on every read until a dependency changes (it used to return a stale value after the first failure), and its readers stay subscribed, so `data-computed:total="$items.length"` recovers once `$items` arrives. `snapshot()` leaves out a computed that is failing rather than throwing, so requests still go out.
- Fixed: `data-style:--accent="…"` set nothing (the keyed form stripped the leading dashes). The key is now used as written; `__case` on `style` is gone with it, CSS property names being kebab-case already.
- Fixed: `data-on:click__outside__once` was used up by the first click anywhere, including one inside the element, and then never fired. `__once` now counts handled events.
- Fixed: with `__debounce` and `__throttle` on the same attribute only the throttle was cancelled on unmount; a pending debounced call could still run afterwards.
- Fixed: every store ever created stayed registered with the reactive graph and was called on every later flush, so pages (and test suites) that create and destroy instances slowed down with each one and never released them. A store now listens only while it has a patch to report.
- Fixed: a path written, replaced by its parent and written again inside one batch (`a.b = 1; a = 5; a.b = 2`) was reported to `onPatch` and `on-signal-patch` as `{ a: null }`.
- Fixed: a server-event field named like an `Object.prototype` member (`toString`, `constructor`) was joined onto the inherited function's source text.
- Security: an `application/json` reply that is not valid JSON is now an error (reported through `onError`, not retried). It used to reach `patch-signals`, which evaluates a non-JSON payload as a JavaScript object literal, so a malformed reply carrying attacker-influenced text could run as code. The object-literal form still works where you write the event yourself: event streams, `@ws` and `runtime.handle`.
- Fixed: an expression starting with `;` (`data-on:click=";$x++"`) hung the page: splitting candidate bodies at semicolons searched backwards from index 0 forever.
- Fixed: a `contentType: 'form'` request from an invalid form fired the form's `invalid` events twice (once from `checkValidity()`, again from `reportValidity()`); it now calls `reportValidity()` alone.
- Importing one request verb no longer bundles the other four (the constructors are marked pure).
- Requests: a `contentType: 'form'` body is labelled by `fetch` itself, so the header reads `application/x-www-form-urlencoded;charset=UTF-8` (the charset is new); every `sigmx-*` response header on an HTML or JSON reply becomes a camel-cased field of the event rather than a fixed list of three; backoff sleeps no longer clear their timer on abort (it resolves nothing).
- Smaller with unchanged behaviour: one shared `@action` proxy handler and promise watch per instance instead of one per evaluation (a list of 1,000 bound rows updates about 15% faster), the effect queue drains by iterating the set and drops its per-effect flag, attribute teardown is a set, the store's link/unlink and leaf retirement are single helpers, `query-string` is flattened, and the morph's internal context is mangled. The expression tokenizer is three sticky regular expressions instead of a character loop (about 440 bytes raw; its output was checked against the old tokenizer on 1.75 million real and random expressions). The casing helpers, the reactive graph's effect constructor and tracker swap and the runtime's attribute removal path are smaller. The morph shares one path for moving kept elements and new shells and syncs form state by property checks (checked against the old morph on 20,000 random trees in Chromium); `patch-elements` passes node lists straight to the mode methods. The request client has one backoff site; event streams decode with `TextDecoderStream` (in every evergreen browser, Firefox since 105) and fetched streams and `@ws` route events through one helper; `boost` uses one navigation function for clicks, submits and back/forward. `bind` reads and writes through three locals instead of adapter objects, and `query-string`, `animate`, `collapse`, `transition`, `class`, `style`, `mask` and most small directives return their teardown and drop aliases.
- Tooling: `scripts/size.mjs --compare <file>` prints the change against an earlier `--json` run; `npm run bench` (`scripts/bench.mjs`) times 18 kernel, DOM and morph cases with `--json`/`--compare`.

**Documentation site, ready for the public.** The homepage and introduction now open with the problem sigmx solves (a framework's power at a hypermedia library's price), the build that decides what ships, and a language-neutral server story; the sidebar gains a **Build tooling** group (overview, auto mode, precompiled expressions, CLI, Vite plugin, bundle sizes, CSP) and an **Extending** group (directives, functions, server-event handlers, packaging, and a complete Plausible analytics recipe whose plugin `website/src/plugins/plausible.ts` is registered on the site through auto mode). Old `/guides/…` URLs for the moved pages redirect. Size tables and the per-plugin line on every reference page are brotli-first. An accuracy sweep removed statements about options dropped in 0.2.0 (`text/javascript` responses, the `retrying` fetch event, `AbortController` as `abort`, `openWhenHidden`, `hx-boost` "not provided") and fixed demos that used removed forms (`data-query-string` bare filter, `on-interval` `.leading`). CONTRIBUTING.md, SECURITY.md and GitHub issue and pull-request templates added.

- Fixed: the docs' `.ex .btn.ghost` buttons were unreadable in light mode (a theme override forced white text), the checkout wizard overflowed at phone widths, and `Live` snippets lost their indentation (MDX strips it from multi-line props; the component re-indents from the tag structure).
- Fixed: the precompiler's uppercase-key lint no longer flags attribute names quoted inside backticks in Markdown prose.
- Source comments no longer describe modifiers removed in 0.2.0.

## 0.2.0 (2026-09-06)

Breaking changes, all pre-1.0 and listed here so an upgrade from 0.1.x is a checklist:

- `data-match-media` takes its query unquoted (`"prefers-color-scheme: dark"`, not `"'…'"`); `mask`, `teleport` and `remove-me` are literals too, with `__dynamic` for expressions.
- `data-trap` and `data-view-transition` are gone; the options and modifiers under "Removed options and modifiers" below are gone.
- Plugin authors: `AttributePlugin.returns` is replaced by `literal`; `Store#scope`, `rewriteActions`, `splitStatements` and `rewriteSignals` are removed in favour of `transform()`/`compileBody()`; expressions run in strict mode.
- `@intl` takes the `Intl` constructor name. `@sigmx/astro` and `@sigmx/hono` 0.2.0 require `sigmx` ^0.2.0.


**A smaller "everything" build, then a hardening pass.** The script-tag bundle with all 50 plugins is 11,801 bytes brotli (was 12,410 with 52; it reached 10,190 before the hardening below added about 1.2 KB of guards and teardown and the strict expression tokenizer another 0.4 KB), the core 4.5 KB and the essentials 9.0 KB (was 8.8 KB). With precompiled expressions the core is 3.8 KB, smaller than before. About a third of that came from rewrites with unchanged behaviour; the rest came from dropping two plugins and a list of options and modifiers, recorded below so the release can be judged as a whole.

Rewrites with unchanged behaviour:

- Runtime, store, reactive graph, request client, morph, `bind`, `patch-elements`, `query-string`, `animate`, `boost`, `@ws` and `scroll-into-view` restructured for size. The bundler settings were already at their floor.
- `@action(` and `$signal` rewriting is one tokenizer pass (see the settled decisions below); `@ws` parses blocks with the same code as event streams (`parseBlock`).
- The morph no longer parks kept elements in a fragment; it holds them by id and moves them where the new tree wants them.
- `match-media` wraps bare `property: value` queries with a simpler heuristic.
- Built-in plugins are declared with compact internal constructors (`src/plugins/def.ts`); `attribute()`, `action()` and `handler()` are unchanged for plugin authors.

Removed plugins: `data-trap` (use a native `<dialog>` with `showModal()`, which traps focus and makes the rest of the page inert) and `data-view-transition` (set `view-transition-name` with `data-style`). 50 plugins remain.

Removed options and modifiers (each was measured at 10–150 bytes brotli; revert the matching hunk to bring one back):

- Runtime: the `sigmx-ready` event, `ignore__self`, the parsed-attribute cache, the `__viewtransition` modifier and `withViewTransition`, the `__delay` modifier (`delay()` stays exported), `recase` styles `snake` and `pascal` (the functions stay exported), string-form `include`/`exclude` filters (pass a RegExp), empty namespaces in `snapshot()`, `delete $.list[i]` notifications (assign instead), the multi-statement "return the last statement" fallback at runtime (the build-time precompiler keeps it), and `Computed.peek()` refreshing.
- Requests: `openWhenHidden` (requests stay open while the tab is hidden), passing an `AbortController` as `abort`, executing `javascript` responses, the `retrying` fetch event, and the `Sigmx-Use-View-Transition` response header / `useViewTransition` field of `patch-elements`. Form requests respect a caller-supplied `Content-Type`. `patch-elements` no longer validates `mode` or warns about missing targets.
- `bind`: `__prop`. `query-string`: the bare filter form and its `__filter` (the keyed form, including `__history`, stays). `computed`: the object form (use the keyed form). `attr`: objects are no longer serialised as JSON.
- Modifiers: `on` `__capture`/`__passive`; `on-intersect` `__full`/`__half` (`__threshold.N` stays); `on-interval` `.leading`; `transition` `__scale`/`__origin` (fade only); `collapse__min`; `animate` `__easing` (eases out) and px→% conversion, CSS properties only; `scroll-into-view` `h*` inline options; `teleport__prepend`; `json-signals__terse`; `persist__session`; `boost__replace`.
Hardening (a review of every module for edge cases; each item has a regression test in `tests/unit/hardening.test.mjs` or `tests/dom/hardening.test.mjs`):

- Security: patches and paths can no longer reach `Object.prototype` (`__proto__`, `constructor`, `prototype` segments are ignored); the server helpers split multi-line values into several `data:` lines and strip newlines from `id` and `event`, so no value can inject a field or an event.
- Reactive graph: a computed that throws while an effect refreshes is routed to that effect's `onError`; an effect loop no longer leaves the other queued effects permanently disabled, and an effect that throws without a handler no longer starves the rest of the flush; an effect whose first run throws (or loops) is disposed; `rootEffect()` (new export) creates effects the running effect does not own, and mounted attributes use it, so a plugin mounted from inside another effect survives that effect's re-runs; `Computed#dispose()` (new) unsubscribes a computed, and the store calls it when a computed leaf is removed or replaced.
- Store: objects and arrays nested inside an array signal are reactive in place; array methods notify once; proxies are cached per signal, so the same array under two paths notifies both and a re-set array does not keep a dead proxy; frozen data is readable through the proxy; storing a proxied array stores the raw array; `merge` respects `ifMissing` and computed leaves when the patch value is an object, and an empty patch no longer creates a namespace over a leaf; reading a namespace subscribes to shape changes; `paths(filter, { computed: false })`; snapshots rooted at a leaf are empty. Dotted keys in objects still mean nesting (documented).
- Runtime: `ctx.cleanup(fn)` returns a function that unregisters `fn`; `ctx.report(error)` routes later failures to `onError`; promises returned by expressions, actions and `mount()` are reported once when they reject; a node that is still connected when its removal is observed (teleport, morph moves) is not unmounted, so its state survives; `destroy()` before `DOMContentLoaded` cancels the pending apply; keyed directives without a key (and the other key/value contracts) report an error instead of writing to the path `''`.
- Expressions: `$a = 1; $a + 1` returns the last statement again at runtime, matching the precompiler; `@action()` inside template-literal `${…}` holes is rewritten; the compile cache is bounded; `recase` keeps leading underscores (`_draft` stays `_draft`), knows `snake` and `pascal` again and rejects unknown styles; decimal modifier arguments (`__debounce.1.5s`, `__threshold.0.5`) parse as one number; `__threshold.abc` falls back to 0.
- Requests: header names are matched case-insensitively (`content-type` overrides the default); the replacement key uses the resolved URL; only a real submit button is passed to `FormData` (a `type=button` trigger used to throw in browsers); an invalid form announces no `started` event; exceptions while applying a response are never retried; the promise resolves with `{ url, status, redirected }` and the `finished` event carries the same fields; backoff sleeps stop on abort; each request's abort hook is unregistered when it finishes; event streams are read in linear time however large one event is.
- Morph: shell elements are created by cloning (an `<article>` shell used to be an `HTMLUnknownElement`), a changed `<script>` is replaced so it runs, kept elements passed over stay connected until they are moved, and a kept element pulled in from elsewhere no longer discards the unkeyed siblings after it. `patch-elements` recognises documents by `<!doctype>`/`<html>` as well, merges `<head>` children by equality (no stylesheet reload flash) and syncs `<html>` attributes.
- boost: the history entry is pushed once the page has arrived, with the final URL (redirects followed, GET form fields included); `formaction`/`formmethod` on the submit button win; `method="dialog"` forms and hash-only popstates are left alone; a failed navigation is reported through `onError`.
- `@ws`: CRLF-delimited blocks are accepted; binary frames are ignored.
- Server helpers: `readSignals` reads a `contentType: 'form'` GET from the query, turns repeated form names into arrays, rejects non-object payloads with 400, and names the failing path in validation messages; `sseStream` ends the stream with an error when the callback throws (the client retries instead of seeing a clean end); the `connection: keep-alive` header is gone (forbidden on HTTP/2); `useViewTransition` is removed from the server helpers, matching the client.
- Directives: `persist` survives corrupted or blocked storage; `transition` switches display where the Web Animations API is missing and, like `collapse` and `custom-validity`, undoes its changes on unmount; `class` removes only classes it added and drops classes whose key disappeared from the object; `style` keeps `--custom` property names; `computed` is disposed with its element; `ref` only clears a path it still owns; `@setAll`/`@toggleAll` skip computed paths; `query-string` keeps the type of its default (`?code=007` stays a string) and no longer depends on `URLSearchParams.size`; `animate` treats a zero duration as an instant write; `bind` clears a field whose signal was removed and does not overwrite a half-typed number; `mask` keeps the caret where the user was typing; `remove-me` rejects unparsable delays; `on-signal-patch:key` fires when an ancestor of the key is removed; `@fit` with an empty input range returns `outMin`; `@peek(value)` returns the value; debounced and throttled handlers are cancelled on unmount.
- Tooling: the Vite scanner accepts files in `include`, defaults to `['src', 'index.html']`, skips broken symlinks and warns when nothing was scanned; the precompiler's syntax check runs in strict mode like the emitted module, decodes numeric entities, and `cspCompiler` creates its Trusted Types policy once per page.
- New guide: Stability and compatibility.
- `@sigmx/hono`: `serveClient({ path })` serves a bundle of your own with the same ETag and cache headers.
- Examples: the Express and Hono examples now build their client with `sigmxAuto()` from `sigmx/vite` (`npm run build`, also run before `dev` and `start`) and serve `public/sigmx.js`, 14 plugins at 9.3 KB brotli instead of the 11.8 KB every-plugin build; the Astro example sets `precompile: { fallback: false }`, leaving the runtime compiler out (8.4 KB brotli for its 13 plugins).

Decisions settled before 1.0 (see the stability guide):

- **One expression pipeline.** `transform()` (new export) rewrites `$name` → `$.name` and `@name(` → `__a.name(` with a tokenizer that respects strings, template holes, comments and regular expressions; the runtime and the build-time precompiler compile the very same strict-mode bodies. Typos such as `cuont = 1` throw `ReferenceError` instead of creating globals; `/$x/` inside a regex is left alone. `with` is gone, and so is `Store#scope`; `rewriteActions`, `splitStatements` and `rewriteSignals` are replaced by `transform`/`compileBody`; `AttributePlugin.returns` is removed (every expression may return a value). Precompiled tables are keyed by source text only, so a plugin gaining an argument keeps older tables valid (arguments are append-only).
- **Literal values are a declared contract.** `AttributePlugin.literal` marks a directive whose value is text rather than an expression, and `__dynamic` opts any of them into an expression. `mask`, `match-media`, `teleport` and `remove-me` are literal; `match-media` therefore takes the query unquoted: `data-match-media:dark="prefers-color-scheme: dark"` (`"'…'"` used to be required).
- **Uppercase keys are linted.** `npm run build` (the Vite and Astro integrations) warns about `data-bind:firstName` and friends, which HTML lowercases before the runtime sees them.
- Dotted keys mean nesting, `_`-prefixed paths keep their underscore, plain objects are namespaces and arrays leaves: all stated as rules in the stability guide.


- Precompiler: `...$signal` (spread) is now rewritten; it used to be mistaken for a member access and threw `$signal is not defined` at runtime.
- Docs: every directive and function reference page documents each modifier and option with its own live demo (110 demos across 44 pages), all checked in a real browser against the built site.
- Test suite: `tests/audit/` probes 151 behaviours against any build; `npm run audit` prints a before/after matrix against `main` (or `--ref`), and `tests/audit/features.test.mjs` pins which probes must pass and which are removed.
- `@intl` takes the `Intl` constructor name: `@intl('NumberFormat', …)` instead of `'number'`. `@ws` ignores blocks without `data` lines.

## 0.1.1 (2026-09-06)

`sigmx` 0.1.1, `@sigmx/astro` 0.1.1, `@sigmx/hono` 0.1.1. The SDKs require `sigmx` 0.1.1 or later.

- `sigmx/server`: the event builders, `sse`, `sseStream`, `html`, `json`, `readSignals` and `validateSignals` live in the core package as plain Fetch-API code; `@sigmx/astro/server` re-exports them. Markup helpers accept anything with a `toString()`, such as JSX nodes and `html` templates.
- `@sigmx/hono` (new): middleware giving handlers `c.var.sigmx` with `signals()` (Standard Schema validation, `SignalsError` as an `HTTPException`), `html()`, `json()`, `events()` and `stream()` on Hono's `streamSSE`; `serveClient()` in `@sigmx/hono/node` serves the script-tag build from `node_modules` with an ETag. The 0.1.0 published earlier the same day declared a peer range that admitted `sigmx` 0.1.0, which lacks `sigmx/server`; it is deprecated.
- Runtime fixes found by the new test suite: async action failures reach `onError` instead of being unhandled rejections, a detected effect loop no longer poisons later flushes, `contentType: 'form'` with a `selector` works from a button outside the form, elements are recognised by node type so the runtime also runs in simulated DOMs, and a subtree reported twice by the observer is mounted once.
- The build cleans `dist` first; 0.1.0 shipped stale pre-rewrite files.
- Test suite in four layers (unit, happy-dom with one file per plugin, Playwright browser, SDKs) and a GitHub Actions workflow covering lint, type-check, tests, size, the docs build and the example apps.
- Examples under `examples/` for Vite, Express, Hono (rendered with Hono JSX) and Astro, styled with Tailwind. Biome formatting and lint across the repository.

## 0.1.0

First release.

- Kernel: versioned reactive graph, path-keyed signal store with JSON merge-patch semantics, expressions evaluated as plain JavaScript with optional build-time precompilation, per-attribute error isolation, configurable attribute and event prefixes.
- 52 opt-in plugins: directives, `@` functions, server-event handlers with an id-aware morph, a streaming fetch client, and the Alpine and htmx ecosystem equivalents.
- Auto mode (`sigmx/vite`, `npx sigmx scan`) that bundles only the plugins your source uses.
- `@sigmx/astro`: integration with `plugins: 'auto'` and `precompile`, plus server helpers for reading signals and streaming patches.
