# sigmx for Craft CMS 6

> **A developer tool, and a prototype.** It adds no fields, settings or control panel screens: you use it from templates and routes. It targets Craft 6, which is in beta and built on Laravel.

The plugin adds the [sigmx](https://sigmx.dev) client to the `<head>` of every site page, so templates need nothing extra. To load it yourself instead, set `sigmx.inject` to `false` in a config file. It lets you answer sigmx requests in two ways.

## From Twig

Templates under `_sigmx/` answer requests at `/sigmx/<name>`, with the request's signals in `signals`. Templates starting with `_` can't be visited as pages, so this route is the only way in.

```twig
{# resources/views/_sigmx/search.twig, answers GET /sigmx/search #}
<ul id="results">
  {% for entry in craft.entries.search(signals.q ?? '').limit(5).all() %}
    <li>{{ entry.link }}</li>
  {% endfor %}
</ul>
```

```twig
<div data-signals="{{ sigmx_signals({ q: '' }) }}">
  <input data-bind:q data-on:input__debounce.250ms="@get('{{ sigmx_url('search') }}')">
  <ul id="results"></ul>
</div>
```

The answer is morphed in by id. To patch somewhere else instead: `{% do sigmx.target('#log', 'append') %}`.

## From PHP

The plugin brings in `sigmx/sigmx`, whose Laravel adapter answers from any route:

```php
use Sigmx\Laravel\Sigmx;
use Sigmx\Stream;

Route::post('kudos', fn () => Sigmx::json(['kudos' => Cache::increment('kudos')]));
Route::post('brew', fn (Request $request) => Sigmx::stream(function (Stream $stream) {
    $stream->patchSignals(['progress' => 50], id: '1');
}));
```

`$request->signals()` and `$request->lastEventId()` are there too. Same-origin requests pass Laravel's CSRF check through the `Origin` header, so sigmx needs no token. Streaming caveats are in [sdks/php](../php/README.md#streaming-from-php).

## Develop

```bash
./bin/build.sh     # copies the client into resources/js
```

[examples/craft](../../examples/craft) creates a Craft 6 beta site in DDEV with the plugin and a demo.
