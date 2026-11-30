<?php

declare(strict_types=1);

use Illuminate\Support\Facades\Route;
use Sigmx\Craft\Http\RenderTemplate;

Route::match(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], 'sigmx/{template}', RenderTemplate::class)
    ->where('template', '.+')
    ->name('sigmx.template');
