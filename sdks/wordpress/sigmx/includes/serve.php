<?php
/**
 * The REST server sends everything as JSON. For sigmx routes this writes HTML and event streams as they are.
 */

declare(strict_types=1);

use Sigmx\Stream;

defined('ABSPATH') || exit;

/** @internal What `sigmx_stream()` puts in a response; the serve filter runs it. */
final class Sigmx_Stream_Body implements JsonSerializable
{
    /** @var callable(Stream): void */
    public $callback;

    public function __construct(callable $callback)
    {
        $this->callback = $callback;
    }

    public function jsonSerialize(): mixed
    {
        // Only reached if something serialises the response before it is served, such as `rest_do_request()`.
        return null;
    }
}

/** @internal Hooked to `rest_pre_serve_request`. */
function sigmx_serve_request(bool $served, $result, WP_REST_Request $request, WP_REST_Server $server): bool
{
    if ($served || !$result instanceof WP_HTTP_Response || !str_starts_with($request->get_route(), '/' . SIGMX_WP_NAMESPACE . '/')) {
        return $served;
    }
    $data = $result->get_data();

    if ($data instanceof Sigmx_Stream_Body) {
        Stream::begin();
        try {
            ($data->callback)(new Stream());
        } catch (Throwable $e) {
            // Headers are gone by now; end the stream and leave the error to the log.
            error_log('sigmx stream: ' . $e);
        }
        return true;
    }

    $type = $result->get_headers()['Content-Type'] ?? '';
    if (is_string($data) && str_starts_with($type, 'text/html')) {
        echo $data; // phpcs:ignore WordPress.Security.EscapeOutput -- the route built this HTML and escaped it.
        return true;
    }
    return $served;
}
