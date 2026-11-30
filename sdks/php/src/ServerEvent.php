<?php

declare(strict_types=1);

namespace Sigmx;

/** One server event: a name and `key value` data lines, with an optional id and retry. */
final class ServerEvent
{
    /** @param list<string> $lines */
    public function __construct(
        public readonly string $event,
        public readonly array $lines,
        public readonly ?string $id = null,
        public readonly ?int $retry = null,
    ) {
    }

    /**
     * The event on the wire. A value that spans several lines becomes several `data: key …` lines
     * (the client joins them again), so no value can inject an extra field or event.
     */
    public function format(): string
    {
        $oneLine = static fn (string $s): string => (string) preg_replace('/[\r\n]+/', ' ', $s);
        $out = [];
        if ($this->id !== null) {
            $out[] = 'id: ' . $oneLine($this->id);
        }
        if ($this->retry !== null) {
            $out[] = 'retry: ' . $this->retry;
        }
        $out[] = 'event: ' . $oneLine($this->event);
        foreach ($this->lines as $line) {
            $i = strpos($line, ' ');
            if ($i === false) {
                $out[] = 'data: ' . $line;
                continue;
            }
            $key = substr($line, 0, $i);
            foreach (preg_split('/\r?\n/', substr($line, $i + 1)) ?: [] as $v) {
                $out[] = "data: {$key} {$v}";
            }
        }
        return implode("\n", $out) . "\n\n";
    }

    public function __toString(): string
    {
        return $this->format();
    }
}
