<?php

declare(strict_types=1);

namespace Sigmx\Craft\Http;

/** The `sigmx` variable in `_sigmx/` templates: `{% do sigmx.target('#log', 'append') %}`. */
final class ResponseTarget
{
    public ?string $selector = null;
    public ?string $mode = null;

    public function target(string $selector, ?string $mode = null): string
    {
        $this->selector = $selector;
        $this->mode = $mode;
        return '';
    }
}
