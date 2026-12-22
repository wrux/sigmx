import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Run in each package's own directory so the reporter checks exactly its dist/.
const reporter = fileURLToPath(new URL('./coverage.mjs', import.meta.url));
const packages = process.argv.slice(2);
if (!packages.length) throw new Error('No packages specified for coverage');
for (const cwd of packages) {
  const dirs = cwd === '.' ? ['unit', 'dom', 'audit'] : ['.'];
  const tests = dirs.flatMap((dir) => {
    const base = join(cwd, 'tests', dir);
    return readdirSync(base, { recursive: cwd === '.' })
      .filter((f) => f.endsWith('.test.mjs'))
      .map((f) => join('tests', dir, f));
  });
  if (!tests.length) throw new Error(`No tests found in ${cwd}`);
  console.log(`Coverage for ${cwd}`);
  const result = spawnSync(
    process.execPath,
    [
      '--test',
      '--experimental-test-coverage',
      '--test-coverage-include=dist/**',
      '--test-coverage-lines=100',
      '--test-coverage-branches=100',
      '--test-coverage-functions=100',
      `--test-reporter=${reporter}`,
      ...tests,
    ],
    { cwd, stdio: 'inherit' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = 1;
}
