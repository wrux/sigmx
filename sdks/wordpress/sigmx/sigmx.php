<?php
/**
 * Plugin Name:       sigmx
 * Plugin URI:        https://sigmx.dev
 * Description:       A developer tool. Loads the sigmx client and gives your theme and plugins PHP helpers to answer sigmx requests with HTML, JSON or a stream of patches. It adds no blocks, settings screens or visual features of its own: you use it from code.
 * Version:           0.1.0-dev
 * Requires at least: 6.5
 * Requires PHP:      8.2
 * Author:            Callum Bonnyman
 * License:           MIT
 * Text Domain:       sigmx
 */

declare(strict_types=1);

defined('ABSPATH') || exit;

const SIGMX_WP_VERSION = '0.1.0-dev';
const SIGMX_WP_NAMESPACE = 'sigmx/v1';

// The PHP core is bundled under lib/. Another plugin may bundle it too, so only autoload what isn't loaded yet.
spl_autoload_register(static function (string $class): void {
    if (str_starts_with($class, 'Sigmx\\')) {
        $file = __DIR__ . '/lib/' . substr($class, 6) . '.php';
        if (is_file($file)) {
            require $file;
        }
    }
});

require __DIR__ . '/includes/functions.php';
require __DIR__ . '/includes/serve.php';
require __DIR__ . '/includes/attributes.php';

add_action('init', 'sigmx_register_client');
add_action('wp_enqueue_scripts', static function (): void {
    /** Return false to load the client yourself, for example only on pages that use it: `sigmx_enqueue()`. */
    if (apply_filters('sigmx_auto_enqueue', true)) {
        sigmx_enqueue();
    }
});
add_filter('rest_pre_serve_request', 'sigmx_serve_request', 10, 4);
