<?php

declare(strict_types=1);

namespace Sigmx;

/**
 * Read the signals a sigmx request carries: the `sigmx` query parameter on GET and DELETE (or the plain
 * query parameters of a `contentType: 'form'` GET), a JSON body, or form fields.
 *
 * Framework adapters pass their request's parts in; plain PHP can call `Signals::fromGlobals()`.
 */
final class Signals
{
  /**
   * @param array<string, mixed> $query
   * @param array<string, mixed> $form
   * @return array<string, mixed>
   */
  public static function read(string $method, string $contentType, array $query, string $body, array $form = []): array
  {
    $method = strtoupper($method);
    try {
      if ($method === 'GET' || $method === 'DELETE') {
        $q = $query[Sigmx::SIGNALS_KEY] ?? null;
        $raw = is_string($q) && $q !== '' ? json_decode($q, true, 512, JSON_THROW_ON_ERROR) : $query;
      } elseif (str_contains($contentType, 'application/json')) {
        $raw = $body === '' ? [] : json_decode($body, true, 512, JSON_THROW_ON_ERROR);
      } elseif (str_contains($contentType, 'form')) {
        $raw = $form;
      } else {
        $raw = [];
      }
    } catch (\JsonException $e) {
      throw new SignalsError('could not parse signals: ' . $e->getMessage(), [], 400);
    }
    if (!is_array($raw) || (array_is_list($raw) && $raw !== [])) {
      throw new SignalsError('signals must be an object', [], 400);
    }
    return $raw;
  }

  /** @return array<string, mixed> */
  public static function fromGlobals(): array
  {
    return self::read(
      $_SERVER['REQUEST_METHOD'] ?? 'GET',
      $_SERVER['CONTENT_TYPE'] ?? '',
      $_GET,
      (string) file_get_contents('php://input'),
      $_POST,
    );
  }
}
