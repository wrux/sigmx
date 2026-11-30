<?php
/**
 * Plugin Name:      sigmx demo
 * Description:      Example use of the sigmx plugin: live search, a counter that posts, and a streamed job. Add [sigmx_demo] to any page.
 * Version:          0.1.0-dev
 * Requires Plugins: sigmx
 * Requires PHP:     8.2
 * License:          MIT
 */

declare(strict_types=1);

namespace SigmxDemo;

use Sigmx\Stream;
use Sigmx\WordPress\Action;
use Sigmx\WordPress\Route;
use Sigmx\WordPress\Shortcode;
use WP_Post;
use WP_REST_Request;
use WP_REST_Response;

defined('ABSPATH') || exit;

final class Demo
{
    private const KUDOS = 'sigmx_demo_kudos';

    /** Live search: GET with the `q` signal, answered with HTML that is morphed over #sigmx-results. */
    #[Route('GET', '/search')]
    public function search(WP_REST_Request $request): WP_REST_Response
    {
        $q = trim((string) (sigmx_signals($request)['q'] ?? ''));
        $posts = $q === '' ? [] : get_posts(['s' => $q, 'posts_per_page' => 5, 'post_status' => 'publish']);
        $items = array_map(
            static fn (WP_Post $p): string => sprintf('<li><a href="%s">%s</a></li>', esc_url(get_permalink($p)), esc_html(get_the_title($p))),
            $posts,
        );
        $body = match (true) {
            $q === '' => '<li class="muted">Type to search posts.</li>',
            $items === [] => '<li class="muted">No posts match.</li>',
            default => implode('', $items),
        };
        return sigmx_html("<ul id=\"sigmx-results\">{$body}</ul>");
    }

    /** Kudos: POST, answered with JSON that is merged into the signals. */
    #[Route('POST', '/kudos')]
    public function kudos(): WP_REST_Response
    {
        $kudos = (int) get_option(self::KUDOS, 0) + 1;
        update_option(self::KUDOS, $kudos, false);
        return sigmx_json(['kudos' => $kudos]);
    }

    /**
     * A streamed job: counts the words in every post, patching progress and a log line as it goes.
     * Event ids let a dropped stream carry on from the last post it finished.
     */
    #[Route('POST', '/word-count')]
    public function wordCount(WP_REST_Request $request): WP_REST_Response
    {
        $ids = get_posts(['fields' => 'ids', 'posts_per_page' => -1, 'post_status' => 'publish', 'orderby' => 'ID', 'order' => 'ASC']);
        $resume = (int) (sigmx_last_event_id($request) ?? -1);

        return sigmx_stream(static function (Stream $stream) use ($ids, $resume): void {
            if ($resume < 0) {
                $stream->patchElements('<ol id="sigmx-log"></ol>')->patchSignals(['progress' => 0, 'running' => true]);
            }
            $total = 0;
            foreach ($ids as $i => $id) {
                $words = str_word_count(wp_strip_all_tags((string) get_post_field('post_content', $id)));
                $total += $words;
                if ($i <= $resume) {
                    continue; // already sent before the stream dropped
                }
                usleep(400_000); // stand-in for real work, so the stream is visible
                $stream
                    ->patchElements(sprintf('<li>%s: %d words</li>', esc_html(get_the_title($id)), $words), '#sigmx-log', 'append')
                    ->patchSignals(['progress' => (int) round(($i + 1) / count($ids) * 100)], id: (string) $i);
                if (!$stream->isOpen()) {
                    return;
                }
            }
            $stream->patchSignals(['running' => false, 'total' => $total]);
        });
    }

    /** Resetting the counter is for editors only: the URL carries their nonce, and the capability is checked. */
    #[Route('DELETE', '/kudos', capability: 'edit_posts')]
    public function resetKudos(): WP_REST_Response
    {
        update_option(self::KUDOS, 0, false);
        return sigmx_json(['kudos' => 0]);
    }

    #[Action('wp_head')]
    public function styles(): void
    {
        echo '<style>.sigmx-demo section{border:1px solid currentColor;border-radius:8px;padding:1rem 1.25rem;margin-block:1.25rem}'
            . '.sigmx-demo .muted{opacity:.6}.sigmx-demo progress{width:100%}</style>';
    }

    #[Shortcode('sigmx_demo')]
    public function render(): string
    {
        $signals = sigmx_attr(['q' => '', 'kudos' => (int) get_option(self::KUDOS, 0), 'progress' => 0, 'running' => false, 'total' => 0]);
        $search = esc_url(sigmx_url('search'));
        $kudos = esc_url(sigmx_url('kudos'));
        $count = esc_url(sigmx_url('word-count'));
        $reset = current_user_can('edit_posts')
            ? "<button data-on:click=\"@delete('{$kudos}')\">Reset</button>"
            : '';

        return <<<HTML
        <div class="sigmx-demo" data-signals="{$signals}">
          <section>
            <h3>Live search</h3>
            <input type="search" placeholder="Search posts…" data-bind:q data-on:input__debounce.250ms="@get('{$search}')">
            <ul id="sigmx-results"><li class="muted">Type to search posts.</li></ul>
          </section>

          <section>
            <h3>Kudos</h3>
            <button data-on:click="@post('{$kudos}')" data-indicator:sending data-attr:disabled="\$sending">
              Give kudos (<span data-text="\$kudos"></span>)
            </button>
            {$reset}
          </section>

          <section>
            <h3>Streamed job</h3>
            <button data-on:click="@post('{$count}')" data-attr:disabled="\$running">Count words in every post</button>
            <progress max="100" data-attr:value="\$progress"></progress>
            <p data-show="!\$running &amp;&amp; \$total &gt; 0">Done: <b data-text="\$total"></b> words in total.</p>
            <ol id="sigmx-log"></ol>
          </section>
        </div>
        HTML;
    }
}

// The sigmx plugin may load after this one, so register once every plugin is in.
add_action('plugins_loaded', static fn () => sigmx_register(Demo::class));
