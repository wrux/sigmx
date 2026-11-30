<?php

declare(strict_types=1);

namespace Sigmx;

/** The request's signals could not be read (400) or failed validation (422). */
final class SignalsError extends \RuntimeException
{
    /** @param list<string> $issues */
    public function __construct(string $message, public readonly array $issues = [], public readonly int $status = 422)
    {
        parent::__construct($message);
    }

    /** @return array{error: string, issues: list<string>} */
    public function toArray(): array
    {
        return ['error' => $this->getMessage(), 'issues' => $this->issues];
    }
}
