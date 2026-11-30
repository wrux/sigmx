<?php

declare(strict_types=1);

namespace Sigmx\Laravel;

use Illuminate\Http\Request;
use Illuminate\Support\ServiceProvider;

/** Adds `$request->signals()`, `$request->isSigmx()` and `$request->lastEventId()`. Discovered automatically. */
final class SigmxServiceProvider extends ServiceProvider
{
    public function boot(): void
    {
        Request::macro('signals', function (): array {
            /** @var Request $this */
            return Sigmx::signals($this);
        });
        Request::macro('isSigmx', function (): bool {
            /** @var Request $this */
            return Sigmx::isSigmxRequest($this);
        });
        Request::macro('lastEventId', function (): ?string {
            /** @var Request $this */
            return Sigmx::lastEventId($this);
        });
    }
}
