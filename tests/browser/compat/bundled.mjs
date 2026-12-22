// Load the same built modules once per worker instead of routing the module graph for every case.
import { buildSync } from 'esbuild';
import { test as base } from './fixture.mjs';

export { expect } from './fixture.mjs';
export const test = base.extend({
  bundle: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright requires destructuring fixture arguments.
    async ({}, use) => {
      const { outputFiles } = buildSync({
        stdin: {
          contents: "export {createSigmx} from './dist/kernel/index.js'; export {all} from './dist/presets/all.js';",
          resolveDir: process.cwd(),
        },
        bundle: true,
        globalName: 'testModules',
        write: false,
      });
      await use(outputFiles[0].text);
    },
    { scope: 'worker' },
  ],
});
