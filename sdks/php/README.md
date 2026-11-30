# sigmx for PHP

The server half of [sigmx](https://sigmx.dev) for PHP 8.2+: read the signals a request carries, and answer with HTML, JSON or a stream of patches. No dependencies. It mirrors `sigmx/server` from the JavaScript package, and the wire format is the same byte for byte.

> **Status: prototype.** Not on Packagist yet.

```php
use Sigmx\Signals;
use Sigmx\Stream;

$signals = Signals::fromGlobals();          // ['q' => 'kettle']

Stream::run(function (Stream $stream) {
    foreach (range(1, 5) as $i) {
        $stream->patchSignals(['progress' => $i * 20], id: (string) $i);
        sleep(1);
    }
});
```

For a plain HTML answer you don't need this package at all: render the fragment, give its root the `id` of the element on the page, and send it as `text/html`.

## Pieces

| | |
| --- | --- |
| `Sigmx::patchElements()`, `removeElements()`, `patchSignals()`, `removeSignals()`, `executeScript()` | build a `ServerEvent`; `(string) $event` is its wire format |
| `Signals::read()`, `Signals::fromGlobals()` | the request's signals as an array; throws `SignalsError` (400) on bad input |
| `Stream` | writes events and flushes each one; `Stream::run()` sets the headers and turns off output buffering in plain PHP |
| `Sigmx::isSigmxRequest()`, `Sigmx::lastEventId()` | read the `Sigmx-Request` and `Last-Event-ID` headers |

## Laravel

With Laravel installed, `Sigmx\Laravel\Sigmx` returns real responses and the service provider (discovered automatically) adds request macros:

```php
use Sigmx\Laravel\Sigmx;
use Sigmx\Stream;

Route::get('/search', fn (Request $r) => Sigmx::html(view('results', ['q' => $r->signals()['q'] ?? ''])));
Route::post('/kudos', fn () => Sigmx::json(['kudos' => Cache::increment('kudos')]));
Route::post('/jobs', fn (Request $r) => Sigmx::stream(function (Stream $s) use ($r) {
    // $r->lastEventId() is set when the browser reconnects
}));
```

Same-origin `fetch` requests pass Laravel 13's CSRF check through the `Origin` and `Sec-Fetch-Site` headers, so sigmx needs no token. On older Laravel versions, send `X-CSRF-TOKEN` with `@post(url, { headers: { 'X-CSRF-TOKEN': '…' } })`.

## Streaming from PHP

PHP streams fine. The things that stop it are around it:

- **Buffering.** `Stream` turns off PHP's own output buffering and sends `X-Accel-Buffering: no` for nginx. Apache's `mod_deflate` and some CDNs still buffer: exclude `text/event-stream` from compression there.
- **Workers.** Under PHP-FPM each open stream holds one worker until it ends. Short jobs (progress, a streamed answer) are fine; for many long-lived connections use FrankenPHP, Swoole or RoadRunner, or the `ws` plugin.
- **Timeouts.** `Stream::run()` lifts `max_execution_time`, but proxies and managed hosts often cut responses at 30–60 s. Give events ids and resume from `lastEventId()`: the client reconnects with it for you.
- **Sessions.** A held session lock blocks the visitor's other requests, so `Stream` releases it before it writes.

## Tests

```bash
composer install && composer test
```
