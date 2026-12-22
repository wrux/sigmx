import base from './stryker.config.json' with { type: 'json' };

export default {
  ...base,
  commandRunner: { command: 'node --test tests/unit/scan.test.mjs' },
  mutate: ['dist/kernel/scan.js'],
  jsonReporter: { fileName: 'test-results/scan-mutation.json' },
};
