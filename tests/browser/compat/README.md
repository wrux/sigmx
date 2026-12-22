# Sigmx browser scenarios

Run `npm run build`, then `SIGMX_CROSS_BROWSER=1 npm run test:browser -- compat/ --retries=0`. Omit `compat/` to include the related browser suites. The [component tests](../../website/components.spec.mjs) require the built site. See [CONTRIBUTING](../../../CONTRIBUTING.md).

| Behavior | Where to look |
|---|---|
| Requests and responses | [Requests](requests.spec.mjs) covers methods, headers, status codes, confirmation and response modes in the document and mounted shadow roots. [Concurrency](concurrency.spec.mjs) checks cancellation, overlapping requests, indicators and late responses. |
| Forms and controls | [Forms](forms.spec.mjs) checks validation, submitter overrides, payloads and repeated fields. [Controls](controls.spec.mjs) and [reset](../reset.spec.mjs) cover keyboard input, selection, disabled options and reset defaults. |
| Navigation | [Integration](integration.spec.mjs) and [navigation](../navigation.spec.mjs) verify base URLs, targets, redirects, fragments, history traversal and stale responses. |
| DOM updates | [Patches](patches.spec.mjs) and [morph](../morph.spec.mjs) cover patch destinations, keyed reordering, drafts, focus, templates and script execution. |
| Reactivity and events | [Directives](directives.spec.mjs) checks bindings, attributes, styles and rendering. [Events](events.spec.mjs) checks filters, propagation, timing and cleanup. |
| Mount and teardown | [Extensions](extensions.spec.mjs) and [lifecycle](lifecycle.spec.mjs) cover plugin registration, ignored trees, persistence, replacement and disposal. |
| Expressions and security | [CSP](csp.spec.mjs), [security](../security.spec.mjs) and [bundles](../bundles.spec.mjs) check script policy, precompiled expressions and shipped builds. |
| Accessibility and text | [Accessibility](../accessibility.spec.mjs), [registry](../registry.spec.mjs) and [text](../text.spec.mjs) check modal boundaries, focus, announcements, motion preferences, multilingual text and input composition. |
| Performance | [Performance](../performance.spec.mjs) and [endurance](../endurance.spec.mjs) measure layout work and check for retained nodes, listeners, subscriptions and timers. |
