---
title: "Reactivity primitives"
description: "signal, computed, effect, batch, untracked."
sidebar: {"order": 3}
---

The kernel's reactive graph is exported for plugin authors and for use outside the DOM.

```ts
import { signal, computed, effect, batch, untracked, onSettled, flush } from 'sigmx'

const n = signal(1)
const double = computed(() => n.value * 2)
const stop = effect(() => console.log(double.value))   // logs 2
batch(() => { n.value = 2; n.value = 3 })              // logs 6 once
untracked(() => n.value)                               // read without subscribing
n.peek()                                               // same, for one signal
n.bump()                                               // notify after mutating an object in place
stop()
```

- `Signal<T>`: `value` (get/set), `peek()`, `bump()`.
- `Computed<T>`: read-only `value`, lazily recomputed; its version moves only when the result changes, so downstream effects can skip runs; `dispose()` unsubscribes it (the store does this when a computed leaf goes).
- `effect(fn, onError?)`: runs now and on change; effects created inside an effect are disposed when the parent re-runs; returns a disposer. `rootEffect(fn, onError?)` is the same but never owned by the running effect: use it for long-lived effects created from inside another effect (mounted attributes use it).
- `batch(fn)` groups writes into one flush. Read-only batches skip the flush.
- `onSettled(fn)` runs after each flush and returns an unsubscribe function. A callback that only updates ordinary DOM content or attributes does not cause another flush.
- `flush()` explicitly flushes queued effects and calls settled callbacks, even without pending writes. Inside a batch it waits for the batch to finish.

If a reader or settled callback throws, sigmx continues notifying the remaining listeners before propagating the first error. A failed batch still delivers writes made before the error.

The graph has no DOM dependency and is tested in Node.
