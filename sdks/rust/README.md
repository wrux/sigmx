# sigmx (Rust)

The Rust SDK for [sigmx](https://github.com/wrux/sigmx): read the signals a request carries, answer with HTML, JSON or a stream of patches, and ship the client from a build that has no Node in it. It runs on native servers and on Cloudflare Workers (`wasm32-unknown-unknown`).

```toml
[dependencies]
sigmx = { version = "0.3", features = ["axum"] }
```

```rust
use axum::{routing::get, Router};
use maud::html;
use serde::Deserialize;
use sigmx::axum::{serve_client, ReadSignals, Sse};
use sigmx::prelude::*;

#[derive(Deserialize)]
struct Search { q: String }

async fn search(ReadSignals(s): ReadSignals<Search>) -> Sse {
    Sse::events([
        PatchElements::new(html! { ul id="towns" { li { (s.q) } } }).into_event(),
        PatchSignals::new(r#"{"searching":false}"#).into_event(),
    ])
}

let app = Router::new()
    .route("/search", get(search))
    .route("/sigmx.js", get(serve_client));
```

```html
<script type="module" src="/sigmx.js"></script>
<input data-bind:q data-on:input__debounce.200ms="@get('/search')" />
<ul id="towns"></ul>
```

## What is in the crate

| module | feature | |
|---|---|---|
| `sigmx` | always | `Event`, `PatchElements`, `PatchSignals`, `ExecuteScript`, `PatchMode`; `html()`, `json()`, `sse()` response descriptions; no dependencies |
| `sigmx::{read_signals, parse_signals, SignalsError}` | `json` (default) | the request side: the `sigmx` query parameter, a JSON body, or form fields, into `serde_json` or your own `Deserialize` type |
| `sigmx::axum` | `axum` | `ReadSignals<T>` and `IsSigmxRequest` extractors, `IntoResponse` for every builder, `Sse` (fixed, stream, channel, or a future that writes as it runs), `serve_client`. Does not enable axum's `tokio` feature, so it builds for wasm32 |
| `sigmx::worker` | `worker` | the same for handlers written against `worker::Request` and `worker::Response`; streams accept non-`Send` futures |
| `sigmx::http` | `http` | `http::Response<String>` from every builder and `read_signals` from `http::request::Parts`, for anything else built on the `http` crate |
| `sigmx::client` | `client` (default) | the client embedded from the same release: `STANDALONE` (compact), `STANDALONE_ALL` (full), `FILES` (the ES module tree), `write_standalone`, `write_standalone_all`, `write_esm`, `ETAG` |
| `sigmx::scan` | `scan` | auto mode: scan `.rs`, `.html` and template files for the directives and functions in use, select the plugins, generate the entry module |
| `sigmx` binary | `cli` | the two above from the command line |
| `sigmx::stream` | `stream` | the runtime-free `SseWriter` and event streams the framework modules build on |

Every builder takes markup as anything that converts into a `String`, so `maud::Markup` (and askama's or your own rendered strings) go straight in.

## Reading signals

GET and DELETE requests carry signals in the `sigmx` query parameter, other methods in a JSON body, and `@post(url, { contentType: 'form' })` requests as form fields (a repeated name becomes an array; values stay strings). `ReadSignals<T>` deserialises into `T`; a payload that cannot be parsed answers 400, one that does not match `T` answers 422, both with a JSON body, the same as the JavaScript SDK. `Option<ReadSignals<T>>` is `None` when the request did not come from the sigmx client, so one route can serve a page to a browser navigation and a partial to sigmx.

## Responding

```rust
html(markup)                                     // morphed by id
html(row).selector("#rows").mode(PatchMode::Append)   // targeted with the sigmx-selector and sigmx-mode headers
json(json!({ "count": 3 }))                       // merged into the signals
sse([PatchElements::new(list).into_event(), PatchSignals::new(r#"{"stale":false}"#).into_event()])
PatchElements::new(markup)                       // a single event is a response too, under axum
```

Streams need no runtime of their own. `Sse::run` polls the handler's future while the response body is read, `Sse::channel` hands you a writer for a task or a broadcast, `Sse::stream` takes any `Stream<Item = Event>`:

```rust
async fn progress() -> Sse {
    Sse::run(|s| async move {
        for step in 1..=10 {
            tokio::time::sleep(Duration::from_millis(150)).await;
            if !s.patch_signals(format!(r#"{{"progress":{}}}"#, step * 10)) { return; } // client gone
        }
    })
}
```

## Cloudflare Workers

The `axum` module builds for wasm32 as it is, so a Worker that routes with axum (through `worker`'s `axum` feature) uses the same handlers. Worker futures are not `Send`; wrap a streaming handler's future in `worker::send::SendFuture`, or write the handler against `worker::Request` and use `sigmx::worker::run`, which takes a plain future. [examples/worker](examples/worker) is a complete Worker with its client built by cargo alone.

## The client without Node

Every release of the crate embeds the client of the same version, so a Rust project never needs npm to get it:

```bash
cargo install sigmx --features cli
sigmx client standalone public/sigmx.js      # compact 40-plugin script, under 10 KB brotli
sigmx client standalone-all public/sigmx.js  # full 50-plugin script
sigmx client unpack public/vendor/sigmx      # the ES modules, for a bundle of your own
sigmx entry src --from ./vendor/sigmx --out public/sigmx.js   # auto mode: an entry registering only what src/ uses
```

The same three calls are functions (`client::write_standalone`, `client::write_esm`, `scan::scan` + `scan::Entry`) for a project with its own Rust asset step, like the `assetc` crate in the Worker example. The generated entry imports each selected plugin from its own module in the unpacked tree (`./vendor/sigmx/plugins/functions/request.js`, not the `plugins/index.js` barrel), so a browser loading it as-is fetches only the selected modules, and a bundler that does not tree-shake re-exports (swc_bundler, as in a Rust asset step) ships only them too. With `Source::Package` the entry imports from `sigmx/plugins`, which the npm package marks side-effect free for Vite and esbuild to prune. ## Your own plugins

A plugin is a module exporting `attribute({ name, mount })`, `action({ name, call })` or `handler({ name, handle })`, importing those helpers from the unpacked tree (`./vendor/sigmx/kernel/index.js`) or from `sigmx` on npm. There are three ways to ship one:

```rust
use sigmx::scan::{CustomPlugin, Entry, Kind};

// 1. Scanned like the built-ins: its definition is read from the file (never run) and it
//    ships when `data-shout` appears in the source. Declare the metadata instead when the file
//    is not in that shape, and `.always()` to ship it regardless.
o.custom = vec![
    CustomPlugin::new("shout", "public/js/shout.js"),
    CustomPlugin::new("toast", "public/js/toast.js").named("toast", Kind::Handler).always(),
];

// 2. Added to any entry, presets included, with a specifier relative to the output file.
let entry = Entry::preset("essentials", from).plugin("shout", "./js/shout.js");

// 3. Registered at runtime from code appended to the entry. Plugins are plain objects, so this
//    also works with the script-tag build: `window.sigmx.use({ type: 'attribute', … })`.
let entry = entry.append("sigmx.use({ type: 'attribute', name: 'inline', mount({ el }) { … } });");
```

From the CLI: `--custom shout=assets/js/shout.js`, `--custom toast=assets/js/toast.js:handler:toast`, `--plugin shout=./js/shout.js`.

Projects that do have a bundler can also install `sigmx` from npm and use `sigmx/vite`; the crate's server side does not care where the client came from.

## Coming from the Datastar SDK

The types line up: `datastar::prelude::*` becomes `sigmx::prelude::*`, `DatastarEvent` is `Event`, `PatchElements::new(html).into()` and `PatchSignals::new(json).into()` are unchanged, and `Display` still renders the wire format. Then update what the client sends: the request header is `sigmx-request` (was `datastar-request`) and the GET query parameter is `sigmx` (was `datastar`), which `ReadSignals` and `is_sigmx_request` already handle. Events are named `sigmx-patch-*`; while a client still accepts both, `createSigmx({ eventPrefix: ['sigmx-', 'datastar-'] })` keeps old backends working. `use_view_transition` has no equivalent and is dropped.

## Licence

MIT
