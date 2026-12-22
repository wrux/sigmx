<?php
// Check initial HTML before hydration can hide an incorrect label or submitted value.
require $argv[1];
$twig = new Twig\Environment(new Twig\Loader\FilesystemLoader(__DIR__ . '/../../website/src/components/ui'), [
    'strict_variables' => true,
    'autoescape' => 'html',
]);

$options = [
    ['value' => '01', 'label' => 'Leading'],
    ['value' => '1', 'label' => 'Plain'],
    ['value' => '0', 'label' => 'Zero', 'checked' => true],
    ['value' => '', 'label' => 'Any', 'checked' => true],
];
$errors = [];
foreach (['select', 'multiselect', 'combobox', 'sheet'] as $name) {
    $html = $twig->render("$name/$name.html.twig", [
        'id' => 'example', 'label' => 'Code', 'name' => 'code',
        'options' => $options, 'value' => $name === 'multiselect' ? ['1'] : '1',
        'groups' => [['legend' => 'Codes', 'name' => 'codes', 'options' => $options]],
    ]);
    $doc = new DOMDocument();
    $doc->loadHTML($html, LIBXML_NOERROR);
    $xpath = new DOMXPath($doc);
    $checks = match ($name) {
        'sheet' => ['//span[@data-text]' => ['1']],
        'combobox' => [
            '//*[@aria-selected="true"]/@data-value' => ['1'],
            '//input[@role="combobox"]/@value' => ['Plain'],
            '//input[@type="hidden"]/@value' => ['1'],
        ],
        'select' => ['//input[@checked]/@value' => ['1'], '//*[@id="example-value"]' => ['Plain']],
        'multiselect' => ['//input[@checked]/@value' => ['1'], '//*[@data-value and not(@style)]/@data-value' => ['1']],
    };
    foreach ($checks as $query => $expected) {
        $actual = array_map(fn($node) => trim($node->textContent), iterator_to_array($xpath->query($query)));
        if ($actual !== $expected) {
            $errors[] = "$name $query expected " . json_encode($expected) . ', got ' . json_encode($actual);
        }
    }
}
if ($errors) {
    throw new RuntimeException(implode("\n", $errors));
}

// Replace only the preview. Serve the same scripts, styles and page shell in both projects.
if ($fixtures = getenv('SIGMX_UI_FIXTURES')) {
    foreach (glob(__DIR__ . '/../../website/src/components/ui/*/*.html.twig') as $template) {
        $name = basename($template, '.html.twig');
        $fixture = json_decode(file_get_contents("$fixtures/$name.json"), true, flags: JSON_THROW_ON_ERROR);
        $page = file_get_contents(__DIR__ . "/../../website/dist/client/ui/$name/index.html");
        $previews = [$name => $twig->render("$name/$name.html.twig", $fixture['props'])];
        if (isset($fixture['variantProps'])) {
            $previews["$name.astro"] = $fixture['variantHtml'];
            $previews["$name.twig"] = $twig->render("$name/$name.html.twig", $fixture['variantProps']);
        }
        foreach ($previews as $key => $preview) {
            $output = str_replace($fixture['rendered'], $preview, $page, $count);
            if ($count !== 1 || trim($preview) === '') {
                throw new RuntimeException("Expected one nonempty preview for $key, found $count matches");
            }
            if (file_put_contents("$fixtures/$key.html", $output) === false) {
                throw new RuntimeException("Could not write $key preview");
            }
        }
    }
}
