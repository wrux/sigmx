import base from './stryker.config.json' with { type: 'json' };

export default {
  ...base,
  commandRunner: {
    command: 'node --test tests/dom/directives/mask.test.mjs tests/dom/directives/two-way-bind.test.mjs',
  },
  ignorePatterns: [...base.ignorePatterns, '!tests/dom/*.mjs', '!tests/dom/directives/*.mjs'],
  mutate: ['dist/plugins/directives/mask.js', 'dist/plugins/directives/two-way-bind.js'],
  jsonReporter: { fileName: 'test-results/forms-mutation.json' },
};
