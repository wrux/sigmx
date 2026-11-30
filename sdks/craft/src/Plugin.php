<?php

declare(strict_types=1);

namespace Sigmx\Craft;

use CraftCms\Cms\Plugin\Plugin as BasePlugin;
use CraftCms\Cms\Support\Facades\HtmlStack;
use CraftCms\Cms\Support\Facades\Twig;
use CraftCms\Cms\View\Enums\Position;
use CraftCms\Cms\View\Events\PageTemplateRendering;
use CraftCms\Cms\View\TemplateMode;
use Illuminate\Support\Facades\Event;
use Sigmx\Craft\Twig\SigmxExtension;

/**
 * sigmx for Craft 6. A developer tool: it adds no fields, settings or control panel screens.
 *
 * - The client is added to the `<head>` of every site page. Set `sigmx.inject` to false in a config file to
 *   add it yourself.
 * - Templates under `_sigmx/` answer sigmx requests at `/sigmx/<name>`, with the request's signals in `signals`.
 * - PHP routes answer with `Sigmx\Laravel\Sigmx::html()`, `::json()` and `::stream()` (from `sigmx/sigmx`).
 */
final class Plugin extends BasePlugin
{
    public string $version = '0.1.0-dev';
    public ?string $name = 'sigmx';
    public ?string $description = 'A developer tool for sigmx: the client, Twig helpers and responses for HTML, JSON and streamed patches.';
    public ?string $developer = 'Callum Bonnyman';
    public ?string $documentationUrl = 'https://sigmx.dev';

    /** Published to `public/vendor/sigmx/craft/` by `artisan vendor:publish --tag=sigmx` and on install. */
    protected array $publishables = [
        __DIR__ . '/../resources/js/sigmx.js' => 'sigmx.js',
    ];

    public function boot(): void
    {
        Twig::registerExtension(new SigmxExtension());

        Event::listen(PageTemplateRendering::class, function (PageTemplateRendering $event): void {
            if ($event->templateMode === TemplateMode::Site && config('sigmx.inject', true)) {
                HtmlStack::jsFile($this->clientUrl(), ['type' => 'module', 'position' => Position::Head->value], 'sigmx');
            }
        });
    }

    public function clientUrl(): string
    {
        $file = __DIR__ . '/../resources/js/sigmx.js';
        $version = is_file($file) ? substr(md5((string) filemtime($file)), 0, 8) : $this->version;
        return $this->asset('sigmx.js') . '?v=' . $version;
    }
}
