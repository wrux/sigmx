<?php

/**
 * PHP routes for the demo, required from the app's routes/web.php. Twig-only endpoints live in views/_sigmx/.
 */

declare(strict_types=1);

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Route;
use Sigmx\Laravel\Sigmx;
use Sigmx\Stream;

// Kudos: POST, answered with JSON that is merged into the signals.
Route::get('demo/kudos', fn () => Sigmx::json(['kudos' => (int) Cache::get('sigmx-demo-kudos', 0)]));
Route::post('demo/kudos', fn () => Sigmx::json(['kudos' => Cache::increment('sigmx-demo-kudos')]));

// A streamed job: progress and a log line per step. Event ids let a dropped stream carry on where it stopped.
Route::post('demo/brew', function (Request $request) {
    $steps = ['Boil the water', 'Warm the pot', 'Add the leaves', 'Steep for four minutes', 'Pour'];
    $resume = (int) ($request->lastEventId() ?? -1);

    return Sigmx::stream(function (Stream $stream) use ($steps, $resume): void {
        if ($resume < 0) {
            $stream->patchElements('<ol id="brew-log"></ol>')->patchSignals(['progress' => 0, 'brewing' => true]);
        }
        foreach ($steps as $i => $step) {
            if ($i <= $resume) {
                continue;
            }
            usleep(500_000); // stand-in for real work, so the stream is visible
            $stream
                ->patchElements('<li>' . e($step) . '</li>', '#brew-log', 'append')
                ->patchSignals(['progress' => (int) round(($i + 1) / count($steps) * 100)], id: (string) $i);
            if (!$stream->isOpen()) {
                return;
            }
        }
        $stream->patchSignals(['brewing' => false]);
    });
});
