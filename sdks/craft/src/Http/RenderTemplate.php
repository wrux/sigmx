<?php

declare(strict_types=1);

namespace Sigmx\Craft\Http;

use CraftCms\Cms\View\TemplateMode;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Sigmx\Laravel\Sigmx;
use Sigmx\SignalsError;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

use function CraftCms\Cms\template;

/**
 * Answers `/sigmx/<name>` with the site template `_sigmx/<name>`, which receives the request's signals as
 * `signals`. Templates that start with `_` can't be reached as pages, so only this route renders them.
 *
 * Without a target the client morphs the template's top-level elements in by id. To patch somewhere else,
 * the template calls `{% do sigmx.target('#log', 'append') %}`.
 */
final class RenderTemplate
{
    public function __invoke(Request $request, string $template): Response
    {
        if (!preg_match('~^[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*$~', $template)) {
            throw new NotFoundHttpException();
        }
        try {
            $signals = Sigmx::signals($request);
        } catch (SignalsError $e) {
            return new Response(json_encode($e->toArray(), JSON_THROW_ON_ERROR), $e->status, ['Content-Type' => 'application/json']);
        }

        $target = new ResponseTarget();
        try {
            $html = template("_sigmx/{$template}", ['signals' => $signals, 'sigmx' => $target], TemplateMode::Site);
        } catch (\Twig\Error\LoaderError) {
            throw new NotFoundHttpException();
        }
        return Sigmx::html($html, $target->selector, $target->mode);
    }
}
