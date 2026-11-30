<?php
/**
 * Attributes for wiring a class's methods into WordPress, registered with `sigmx_register()`.
 *
 *     final class Shop
 *     {
 *         #[Route('GET', '/basket')]
 *         public function basket(WP_REST_Request $request): WP_REST_Response { … }
 *
 *         #[Action('init')]
 *         public function registerTypes(): void { … }
 *
 *         #[Filter('the_title', priority: 20)]
 *         public function title(string $title, int $id): string { … }
 *
 *         #[Shortcode('basket')]
 *         public function render(array $atts): string { … }
 *     }
 *
 *     sigmx_register(Shop::class);
 *
 * Methods must be public. The number of arguments an action or filter receives comes from the method's
 * parameters, so there is no `accepted_args` to keep in step.
 */

declare(strict_types=1);

namespace Sigmx\WordPress;

defined('ABSPATH') || exit;

#[\Attribute(\Attribute::TARGET_METHOD | \Attribute::IS_REPEATABLE)]
final class Action
{
    public function __construct(public readonly string $hook, public readonly int $priority = 10)
    {
    }
}

#[\Attribute(\Attribute::TARGET_METHOD | \Attribute::IS_REPEATABLE)]
final class Filter
{
    public function __construct(public readonly string $hook, public readonly int $priority = 10)
    {
    }
}

/**
 * A sigmx endpoint under `/wp-json/sigmx/v1/`. Public unless you give `capability` (checked with
 * `current_user_can`) or `permission`, the name of a method on the same class that returns true, false or a WP_Error.
 */
#[\Attribute(\Attribute::TARGET_METHOD | \Attribute::IS_REPEATABLE)]
final class Route
{
    /** @param string|list<string> $methods */
    public function __construct(
        public readonly string|array $methods,
        public readonly string $path,
        public readonly ?string $capability = null,
        public readonly ?string $permission = null,
    ) {
    }
}

#[\Attribute(\Attribute::TARGET_METHOD | \Attribute::IS_REPEATABLE)]
final class Shortcode
{
    public function __construct(public readonly string $tag)
    {
    }
}

/**
 * @internal Use `sigmx_register()`.
 *
 * @param object|class-string $handler
 */
function register(object|string $handler): object
{
    $instance = is_string($handler) ? new $handler() : $handler;
    $class = new \ReflectionObject($instance);

    foreach ($class->getMethods(\ReflectionMethod::IS_PUBLIC) as $method) {
        $callback = $method->getClosure($method->isStatic() ? null : $instance);
        $arity = max(1, $method->getNumberOfParameters());

        foreach ($method->getAttributes() as $attribute) {
            $hook = match ($attribute->getName()) {
                Action::class, Filter::class, Route::class, Shortcode::class => $attribute->newInstance(),
                default => null,
            };
            match (true) {
                $hook instanceof Action => add_action($hook->hook, $callback, $hook->priority, $arity),
                $hook instanceof Filter => add_filter($hook->hook, $callback, $hook->priority, $arity),
                $hook instanceof Shortcode => add_shortcode($hook->tag, $callback),
                $hook instanceof Route => sigmx_route($hook->methods, $hook->path, $callback, [
                    'permission' => permission($hook, $instance, $class),
                ]),
                default => null,
            };
        }
    }
    return $instance;
}

/** @internal */
function permission(Route $route, object $instance, \ReflectionObject $class): callable
{
    if ($route->permission !== null) {
        if (!$class->hasMethod($route->permission)) {
            throw new \LogicException(sprintf('%s has no method %s() for the permission of %s', $class->getName(), $route->permission, $route->path));
        }
        return $class->getMethod($route->permission)->getClosure($instance);
    }
    if ($route->capability !== null) {
        $capability = $route->capability;
        return static fn (): bool => current_user_can($capability);
    }
    return '__return_true';
}
