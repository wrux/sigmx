# sigmx for WordPress

> **This is a developer tool.** It adds no blocks, settings screens, shortcodes or visual features. Installing it on its own changes nothing you can see. It's for theme and plugin developers who write PHP and want server-rendered interactivity without a JavaScript build.

> **Status: prototype.** Not in the plugin directory yet.

The plugin loads the [sigmx](https://sigmx.dev) client on the front end and gives your code a small API for answering sigmx requests with HTML, JSON or a stream of patches. Endpoints are REST routes under `/wp-json/sigmx/v1/`, so WordPress's routing, authentication and capability checks all apply.

Requires WordPress 6.5+ and PHP 8.2+.

## With attributes

Put `#[Route]`, `#[Action]`, `#[Filter]` and `#[Shortcode]` on public methods and register the class once. The number of arguments a hook passes comes from the method's parameters, so there's no `accepted_args` to keep in step.

```php
use Sigmx\WordPress\{Action, Filter, Route, Shortcode};

final class Basket
{
    #[Route('GET', '/basket')]
    public function show(WP_REST_Request $request): WP_REST_Response
    {
        $q = sigmx_signals($request)['q'] ?? '';
        return sigmx_html('<ul id="basket">…</ul>');   // morphed in by id
    }

    #[Route('DELETE', '/basket', capability: 'manage_woocommerce')]
    public function clear(): WP_REST_Response
    {
        return sigmx_json(['count' => 0]);             // merged into the signals
    }

    #[Route('POST', '/basket/sync', permission: 'canSync')]
    public function sync(WP_REST_Request $request): WP_REST_Response
    {
        return sigmx_stream(function (Sigmx\Stream $stream) {
            $stream->patchSignals(['progress' => 50], id: '1');
        });
    }

    public function canSync(WP_REST_Request $request): bool
    {
        return is_user_logged_in();
    }

    #[Filter('the_title', priority: 20)]
    public function title(string $title, int $post_id): string { return $title; }

    #[Action('wp_footer')]
    public function footer(): void {}

    #[Shortcode('basket')]
    public function render(array $atts): string
    {
        $url = esc_url(sigmx_url('basket'));
        return "<div data-signals=\"" . sigmx_attr(['q' => '']) . "\">
                  <input data-bind:q data-on:input__debounce.250ms=\"@get('{$url}')\">
                  <ul id=\"basket\"></ul>
                </div>";
    }
}

add_action('plugins_loaded', fn () => sigmx_register(Basket::class));
```

## With functions

Everything the attributes do is also a plain function:

```php
sigmx_route('GET', '/search', function (WP_REST_Request $request) {
    return sigmx_html('<ul id="results">…</ul>');
});
```

| function | |
| --- | --- |
| `sigmx_route($methods, $path, $callback, ['permission' => …])` | register an endpoint; public unless you pass `permission` |
| `sigmx_register($class_or_instance)` | wire up a class's attributes |
| `sigmx_url($path, $query = [])` | the endpoint's URL; carries a REST nonce for logged-in visitors, so requests run as them |
| `sigmx_signals($request)` | the request's signals; bad input becomes a 400 for you |
| `sigmx_html($html, $selector = null, $mode = null)` | HTML to morph in by id, or into `$selector` with `$mode` |
| `sigmx_json($signals, $only_if_missing = false)` | signals to merge |
| `sigmx_stream(fn (Sigmx\Stream $s) => …)` | a stream of events, each flushed as it is sent |
| `sigmx_events(...$events)` | a few events at once |
| `sigmx_last_event_id($request)` | where a reconnecting stream left off |
| `sigmx_attr($signals)` | signals escaped for `data-signals` |
| `sigmx_enqueue()` | load the client yourself when `sigmx_auto_enqueue` is false |

Filters: `sigmx_auto_enqueue` (default `true`, loads the client on every front-end page) and `sigmx_client_url`.

## Hosting

Plain HTML and JSON answers work on any host. Streaming works too, but some hosts get in the way: nginx needs FastCGI buffering off (the plugin sends `X-Accel-Buffering: no`), each open stream holds a PHP worker, and managed hosts often cut long responses at 30–60 s. Keep streams short and give events ids: the client reconnects and `sigmx_last_event_id()` says where to carry on. See [sdks/php](../php/README.md#streaming-from-php).

Escape `<`, `>` and `&` in expressions (`esc_attr()` does it, or write `&gt;`). WordPress's `wptexturize` runs over post content, including shortcode output in block themes, and it reads a raw `>` inside an attribute as the end of the tag, then turns the quotes after it into curly ones.

The client runs expressions with `new Function`, so a strict Content Security Policy needs `'unsafe-eval'`. Precompiled expressions need the JavaScript build and aren't available here yet.

## Develop

```bash
./sigmx/bin/build.sh        # copies the PHP core and the client into the plugin
```

[examples/wordpress](../../examples/wordpress) runs it in DDEV with a demo plugin.
