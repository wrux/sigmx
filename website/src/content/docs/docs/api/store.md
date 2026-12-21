---
title: "Store"
description: "The path-keyed signal store."
sidebar: {"order": 2}
---

```ts
import { createStore } from 'sigmx'
const store = createStore()
```

| method | |
|---|---|
| `get(path)` | value at a dotted path: a leaf value, a namespace proxy, or `undefined`. Reads subscribe the current effect. |
| `set(path, value)` | replace the value; plain objects become namespaces; `null`/`undefined` removes |
| `merge(patch, { at?, ifMissing? })` | JSON merge-patch into the root or a path; computed leaves are skipped |
| `remove(path)` | remove a leaf or a whole namespace |
| `has(path)` | |
| `define(path, signal)` | install a `Signal` or `Computed` as the leaf |
| `paths(filter?, { computed? })` | every leaf path, optionally filtered; `computed: false` leaves computeds out |
| `snapshot(filter?, { at?, computed? })` | plain-object copy |
| `onPatch(fn)` | called after each settled batch with the nested patch; returns an unsubscribe |
| `$` | root namespace proxy |

When you merge at a path or use a dotted key, the store checks the parent paths too. For example, if `user.label` is computed, merging `{ 'user.label.text': 'new', 'user.age': 30 }` updates only the age. With `ifMissing: true`, an existing leaf also keeps its value when a patch supplies a child path.

Filters are `{ include?: RegExp; exclude?: RegExp }` or a predicate over paths.
