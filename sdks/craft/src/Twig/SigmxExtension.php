<?php

declare(strict_types=1);

namespace Sigmx\Craft\Twig;

use Sigmx\Sigmx;
use Twig\Extension\AbstractExtension;
use Twig\TwigFunction;

/**
 *     <div data-signals="{{ sigmx_signals({ q: '' }) }}">  signals as JSON, escaped by Twig as usual
 *     @get('{{ sigmx_url('search') }}')                  the URL of the `_sigmx/search` template
 */
final class SigmxExtension extends AbstractExtension
{
    public function getFunctions(): array
    {
        return [
            new TwigFunction('sigmx_signals', static fn (array $signals): string => Sigmx::encode($signals)),
            new TwigFunction('sigmx_url', static fn (string $template, array $query = []): string => url('sigmx/' . ltrim($template, '/')) . ($query ? '?' . http_build_query($query) : '')),
        ];
    }
}
