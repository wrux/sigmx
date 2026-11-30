<?php

declare(strict_types=1);

namespace Sigmx;

/** Event builders and protocol constants. Mirrors `sigmx/server` in the JavaScript package. */
final class Sigmx
{
    public const SIGNALS_KEY = 'sigmx';
    public const EVENT_PATCH_ELEMENTS = 'sigmx-patch-elements';
    public const EVENT_PATCH_SIGNALS = 'sigmx-patch-signals';
    public const MODES = ['outer', 'inner', 'replace', 'prepend', 'append', 'before', 'after', 'remove'];

    /** Patch HTML into the page. Without a selector, top-level elements are morphed by id. */
    public static function patchElements(
        string|\Stringable $html,
        ?string $selector = null,
        ?string $mode = null,
        ?string $id = null,
        ?int $retry = null,
    ): ServerEvent {
        if ($mode !== null && !in_array($mode, self::MODES, true)) {
            throw new \InvalidArgumentException("unknown patch mode: {$mode}");
        }
        $lines = [];
        if ($selector !== null) {
            $lines[] = "selector {$selector}";
        }
        if ($mode !== null && $mode !== 'outer') {
            $lines[] = "mode {$mode}";
        }
        $lines[] = 'elements ' . trim((string) $html);
        return new ServerEvent(self::EVENT_PATCH_ELEMENTS, $lines, $id, $retry);
    }

    public static function removeElements(string $selector, ?string $id = null, ?int $retry = null): ServerEvent
    {
        return new ServerEvent(self::EVENT_PATCH_ELEMENTS, ["selector {$selector}", 'mode remove'], $id, $retry);
    }

    /**
     * Merge signals (JSON merge-patch: null removes). Accepts an array or pre-serialised JSON.
     *
     * @param array<string, mixed>|string $signals
     */
    public static function patchSignals(
        array|string $signals,
        bool $onlyIfMissing = false,
        ?string $id = null,
        ?int $retry = null,
    ): ServerEvent {
        $lines = $onlyIfMissing ? ['onlyIfMissing true'] : [];
        $lines[] = 'signals ' . (is_string($signals) ? $signals : self::encode($signals));
        return new ServerEvent(self::EVENT_PATCH_SIGNALS, $lines, $id, $retry);
    }

    /** @param list<string> $paths dotted signal paths, such as `user.email` */
    public static function removeSignals(array $paths, ?string $id = null, ?int $retry = null): ServerEvent
    {
        $patch = [];
        foreach ($paths as $path) {
            $cur = &$patch;
            $keys = explode('.', $path);
            $last = array_pop($keys);
            foreach ($keys as $k) {
                if (!isset($cur[$k]) || !is_array($cur[$k])) {
                    $cur[$k] = [];
                }
                $cur = &$cur[$k];
            }
            $cur[$last] = null;
            unset($cur);
        }
        return self::patchSignals($patch, false, $id, $retry);
    }

    /** @param array<string, string> $attributes */
    public static function executeScript(
        string $script,
        bool $autoRemove = true,
        array $attributes = [],
        ?string $id = null,
        ?int $retry = null,
    ): ServerEvent {
        $attrs = ($autoRemove ? ['data-init' => 'el.remove()'] : []) + $attributes;
        $text = '';
        foreach ($attrs as $k => $v) {
            $text .= ' ' . $k . '="' . str_replace('"', '&quot;', $v) . '"';
        }
        return self::patchElements("<script{$text}>{$script}</script>", 'body', 'append', $id, $retry);
    }

    /** True when the request came from sigmx (`Sigmx-Request: true`). */
    public static function isSigmxRequest(?array $server = null): bool
    {
        $server ??= $_SERVER;
        return ($server['HTTP_SIGMX_REQUEST'] ?? '') === 'true';
    }

    /** The id the browser last saw, sent as `Last-Event-ID` when a stream reconnects. */
    public static function lastEventId(?array $server = null): ?string
    {
        $server ??= $_SERVER;
        $id = $server['HTTP_LAST_EVENT_ID'] ?? null;
        return is_string($id) && $id !== '' ? $id : null;
    }

    /** @param array<string, mixed> $value */
    public static function encode(array $value): string
    {
        // An empty array must be an object for a merge-patch, not `[]`.
        return $value === [] ? '{}' : json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }
}
