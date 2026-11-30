<?php
/**
 * The public API: everything a theme or plugin calls is a `sigmx_*` function defined here.
 */

declare(strict_types=1);

use Sigmx\ServerEvent;
use Sigmx\Signals;
use Sigmx\SignalsError;
use Sigmx\Sigmx;
use Sigmx\Stream;

defined('ABSPATH') || exit;

/** @internal Registers the client as a script module; `sigmx_enqueue()` puts it on the page. */
function sigmx_register_client(): void
{
    wp_register_script_module(
        'sigmx',
        apply_filters('sigmx_client_url', plugins_url('assets/sigmx.js', dirname(__DIR__) . '/sigmx.php')),
        [],
        SIGMX_WP_VERSION,
    );
}

/** Load the sigmx client on this page. Called for you on every front-end page unless `sigmx_auto_enqueue` is false. */
function sigmx_enqueue(): void
{
    wp_enqueue_script_module('sigmx');
}

/**
 * Register an endpoint that sigmx can call. It is a REST route under `/wp-json/sigmx/v1/`, so WordPress's
 * routing, URL parameters and authentication all apply.
 *
 *     sigmx_route('GET', '/search', function (WP_REST_Request $request) {
 *         $q = sigmx_signals($request)['q'] ?? '';
 *         return sigmx_html('<ul id="results">…</ul>');
 *     });
 *
 * Routes are public unless you pass `permission`, a callback that receives the request and returns true,
 * false or a WP_Error (`fn () => current_user_can('edit_posts')`).
 *
 * @param string|list<string> $methods `GET`, `POST`, `['PUT', 'PATCH']`…
 * @param callable(WP_REST_Request): mixed $callback returns `sigmx_html()`, `sigmx_json()`, `sigmx_stream()` or any REST response
 * @param array{permission?: callable, args?: array<string, mixed>} $options
 */
function sigmx_route(string|array $methods, string $path, callable $callback, array $options = []): void
{
    $register = static function () use ($methods, $path, $callback, $options): void {
        register_rest_route(SIGMX_WP_NAMESPACE, '/' . ltrim($path, '/'), [
            'methods' => $methods,
            'callback' => static function (WP_REST_Request $request) use ($callback) {
                try {
                    return $callback($request);
                } catch (SignalsError $e) {
                    return new WP_REST_Response($e->toArray(), $e->status);
                }
            },
            'permission_callback' => $options['permission'] ?? '__return_true',
            'args' => $options['args'] ?? [],
        ]);
    };
    did_action('rest_api_init') ? $register() : add_action('rest_api_init', $register);
}

/**
 * The URL of a sigmx route, for `@get()` and friends. For a logged-in visitor it carries a REST nonce, so
 * the request runs as that user and `permission` callbacks can check their capabilities.
 *
 * @param array<string, scalar> $query
 */
function sigmx_url(string $path, array $query = []): string
{
    $url = rest_url(SIGMX_WP_NAMESPACE . '/' . ltrim($path, '/'));
    if (is_user_logged_in()) {
        $query['_wpnonce'] = wp_create_nonce('wp_rest');
    }
    return $query ? add_query_arg(array_map('rawurlencode', array_map('strval', $query)), $url) : $url;
}

/**
 * The signals the request carries, as an array. Throws `Sigmx\SignalsError` when they can't be read; inside a
 * `sigmx_route()` callback that becomes a 400 response for you.
 *
 * @return array<string, mixed>
 */
function sigmx_signals(WP_REST_Request $request): array
{
    return Signals::read(
        $request->get_method(),
        (string) $request->get_header('content-type'),
        $request->get_query_params(),
        (string) $request->get_body(),
        $request->get_body_params(),
    );
}

/** Answer with HTML. Without a selector, the client morphs its top-level elements into the page by id. */
function sigmx_html(string $html, ?string $selector = null, ?string $mode = null, int $status = 200): WP_REST_Response
{
    $response = new WP_REST_Response($html, $status);
    $response->header('Content-Type', 'text/html; charset=' . get_option('blog_charset'));
    if ($selector !== null) {
        $response->header('sigmx-selector', $selector);
    }
    if ($mode !== null) {
        $response->header('sigmx-mode', $mode);
    }
    return $response;
}

/**
 * Answer with signals to merge into the page.
 *
 * @param array<string, mixed> $signals
 */
function sigmx_json(array $signals, bool $only_if_missing = false, int $status = 200): WP_REST_Response
{
    $response = new WP_REST_Response((object) $signals, $status);
    if ($only_if_missing) {
        $response->header('sigmx-only-if-missing', 'true');
    }
    return $response;
}

/**
 * Answer with a stream of events, written while `$callback` runs.
 *
 *     return sigmx_stream(function (Sigmx\Stream $stream) {
 *         foreach ($jobs as $i => $job) {
 *             $stream->patchSignals(['done' => $i + 1], id: (string) $i);
 *         }
 *     });
 *
 * Each open stream holds a PHP worker, and some hosts buffer or cut off long responses: keep streams short
 * and give events ids so a dropped stream resumes from `sigmx_last_event_id()`.
 *
 * @param callable(Stream): void $callback
 */
function sigmx_stream(callable $callback): WP_REST_Response
{
    $response = new WP_REST_Response(new Sigmx_Stream_Body($callback));
    foreach (Stream::headers() as $name => $value) {
        $response->header($name, $value);
    }
    return $response;
}

/** Answer with a few events at once, in the event-stream format. */
function sigmx_events(ServerEvent ...$events): WP_REST_Response
{
    return sigmx_stream(static function (Stream $stream) use ($events): void {
        foreach ($events as $event) {
            $stream->send($event);
        }
    });
}

/** The id of the last event the browser saw, when a stream reconnects. */
function sigmx_last_event_id(WP_REST_Request $request): ?string
{
    $id = $request->get_header('last_event_id');
    return is_string($id) && $id !== '' ? $id : null;
}

/** True when the request was sent by sigmx. */
function sigmx_is_request(WP_REST_Request $request): bool
{
    return $request->get_header('sigmx_request') === 'true';
}

/**
 * Wire up a class's `#[Action]`, `#[Filter]`, `#[Route]` and `#[Shortcode]` methods. Pass a class name
 * (constructed with no arguments) or an instance you built yourself. Returns the instance.
 *
 * @template T of object
 * @param T|class-string<T> $handler
 * @return T
 */
function sigmx_register(object|string $handler): object
{
    return \Sigmx\WordPress\register($handler);
}

/**
 * Signals as an escaped attribute value, for `data-signals`.
 *
 *     <div data-signals="<?= sigmx_attr(['count' => 0]) ?>">
 *
 * @param array<string, mixed> $signals
 */
function sigmx_attr(array $signals): string
{
    return esc_attr(Sigmx::encode($signals));
}
