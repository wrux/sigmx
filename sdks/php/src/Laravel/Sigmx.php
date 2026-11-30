<?php

declare(strict_types=1);

namespace Sigmx\Laravel;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Sigmx\ServerEvent;
use Sigmx\Signals;
use Sigmx\Stream;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Laravel responses for sigmx. Also available as `$request->signals()` and the other request macros the
 * service provider adds.
 *
 *     Route::post('/jobs', fn () => Sigmx::stream(function (Stream $s) {
 *         foreach (range(1, 5) as $i) {
 *             $s->patchSignals(['done' => $i], id: (string) $i);
 *             sleep(1);
 *         }
 *     }));
 */
final class Sigmx
{
    /** @return array<string, mixed> */
    public static function signals(Request $request): array
    {
        return Signals::read(
            $request->getMethod(),
            (string) $request->headers->get('Content-Type', ''),
            $request->query->all(),
            (string) $request->getContent(),
            $request->request->all(),
        );
    }

    public static function isSigmxRequest(Request $request): bool
    {
        return $request->headers->get('Sigmx-Request') === 'true';
    }

    public static function lastEventId(Request $request): ?string
    {
        $id = $request->headers->get('Last-Event-ID');
        return $id === null || $id === '' ? null : $id;
    }

    /** HTML to morph in by id, or into `$selector` with `$mode`. */
    public static function html(string|\Stringable $html, ?string $selector = null, ?string $mode = null, int $status = 200): Response
    {
        $headers = ['Content-Type' => 'text/html; charset=UTF-8'];
        if ($selector !== null) {
            $headers['sigmx-selector'] = $selector;
        }
        if ($mode !== null) {
            $headers['sigmx-mode'] = $mode;
        }
        return new Response((string) $html, $status, $headers);
    }

    /** @param array<string, mixed> $signals */
    public static function json(array $signals, bool $onlyIfMissing = false, int $status = 200): JsonResponse
    {
        return new JsonResponse((object) $signals, $status, $onlyIfMissing ? ['sigmx-only-if-missing' => 'true'] : []);
    }

    /**
     * Stream events while `$callback` runs. Each event is flushed as it is sent.
     *
     * @param callable(Stream): void $callback
     * @param array<string, string> $headers
     */
    public static function stream(callable $callback, int $status = 200, array $headers = []): StreamedResponse
    {
        return new StreamedResponse(static function () use ($callback): void {
            // A session lock held for the life of the stream would block the visitor's other requests.
            if (function_exists('session') && app()->bound('session') && session()->isStarted()) {
                session()->save();
            }
            while (ob_get_level() > 0) {
                ob_end_flush();
            }
            ignore_user_abort(true);
            set_time_limit(0);
            $callback(new Stream());
        }, $status, Stream::headers() + $headers);
    }

    public static function events(ServerEvent ...$events): StreamedResponse
    {
        return self::stream(static function (Stream $stream) use ($events): void {
            foreach ($events as $event) {
                $stream->send($event);
            }
        });
    }
}
