<?php

declare(strict_types=1);

namespace Sigmx;

/**
 * Stream events from plain PHP: sends the headers, turns off PHP's output buffering, and flushes after
 * every event so each one reaches the browser as it is sent.
 *
 *     Stream::run(function (Stream $s) {
 *         foreach (range(1, 10) as $i) {
 *             $s->patchSignals(['progress' => $i * 10], id: (string) $i);
 *             sleep(1);
 *         }
 *     });
 *
 * Under PHP-FPM each open stream holds one worker, and proxies may still buffer or time out: see the README.
 */
final class Stream
{
    /** @var callable(string): void */
    private $write;
    private bool $open = true;

    /** @param (callable(string): void)|null $write where formatted events go; defaults to echo + flush */
    public function __construct(?callable $write = null)
    {
        $this->write = $write ?? static function (string $chunk): void {
            echo $chunk;
            flush();
        };
    }

    /** @return array<string, string> */
    public static function headers(): array
    {
        return [
            'Content-Type' => 'text/event-stream',
            'Cache-Control' => 'no-cache',
            // nginx (and DDEV, Forge, most managed hosts) buffer FastCGI output unless told not to.
            'X-Accel-Buffering' => 'no',
        ];
    }

    /** Prepare a plain-PHP response for streaming. Called by `run()`. */
    public static function begin(): void
    {
        // A held session lock would block the same visitor's other requests for the life of the stream.
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_write_close();
        }
        if (!headers_sent()) {
            foreach (self::headers() as $name => $value) {
                header("{$name}: {$value}");
            }
        }
        @ini_set('zlib.output_compression', '0');
        while (ob_get_level() > 0) {
            ob_end_clean();
        }
        ignore_user_abort(true);
        set_time_limit(0);
    }

    /** Stream events while `$fn` runs, in plain PHP. */
    public static function run(callable $fn): void
    {
        self::begin();
        $fn(new self());
    }

    /** Write events in one go, for a short response that still uses the event-stream format. */
    public static function emit(ServerEvent ...$events): void
    {
        self::begin();
        $s = new self();
        foreach ($events as $e) {
            $s->send($e);
        }
    }

    /** False once the browser has gone; only known after a write, so check it after `send()`. */
    public function isOpen(): bool
    {
        return $this->open && connection_aborted() === 0;
    }

    public function send(ServerEvent $event): self
    {
        if ($this->open) {
            ($this->write)($event->format());
            if (connection_aborted() !== 0) {
                $this->open = false;
            }
        }
        return $this;
    }

    public function patchElements(string|\Stringable $html, ?string $selector = null, ?string $mode = null, ?string $id = null, ?int $retry = null): self
    {
        return $this->send(Sigmx::patchElements($html, $selector, $mode, $id, $retry));
    }

    public function removeElements(string $selector, ?string $id = null): self
    {
        return $this->send(Sigmx::removeElements($selector, $id));
    }

    /** @param array<string, mixed>|string $signals */
    public function patchSignals(array|string $signals, bool $onlyIfMissing = false, ?string $id = null, ?int $retry = null): self
    {
        return $this->send(Sigmx::patchSignals($signals, $onlyIfMissing, $id, $retry));
    }

    /** @param list<string> $paths */
    public function removeSignals(array $paths, ?string $id = null): self
    {
        return $this->send(Sigmx::removeSignals($paths, $id));
    }

    public function executeScript(string $script, bool $autoRemove = true, ?string $id = null): self
    {
        return $this->send(Sigmx::executeScript($script, $autoRemove, [], $id));
    }
}
