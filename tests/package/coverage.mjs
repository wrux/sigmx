// Exercise the actual reporter and Node's exit status with intentionally incomplete builds.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'sigmx-coverage-'));
const write = (path, body) => writeFileSync(join(root, path), body);
const check = (expected, args = [root]) => {
  const { status, error, stdout, stderr } = spawnSync(process.execPath, ['scripts/test-coverage.mjs', ...args], {
    encoding: 'utf8',
  });
  if (error) throw error;
  const log = stdout + stderr;
  assert.equal(status, expected ? 1 : 0, log);
  if (expected) assert.match(log, expected);
};

try {
  mkdirSync(join(root, 'dist', 'nested'), { recursive: true });
  mkdirSync(join(root, 'tests'));
  write('package.json', '{"type":"module"}');
  const entry = 'import "../dist/lib.js";';
  write('tests/check.test.mjs', entry);
  write('dist/lib.js', 'export const value = 1;');
  write('dist/types.js', '//# sourceMappingURL=types.js.map\n');
  check();
  check(/No packages/, []);
  for (const name of ['nested/new.js', 'new.mjs', 'new.cjs', 'sigmx.standalone.js']) {
    write(`dist/${name}`, 'const unused = 1;');
    check(/Missing coverage for/);
    write('tests/check.test.mjs', `${entry} import "../dist/${name}";`);
    check();
    write('tests/check.test.mjs', entry);
    rmSync(join(root, 'dist', name));
  }

  // A single miss can round to 100.00% in the printed report.
  const padding = '(()=>1)();\n'.repeat(21000);
  write('dist/lib.js', `export const pick = x => x ? 1 : 2; pick(true);\n${padding}`);
  check(/Uncovered branches in .*lib.js at lines 1/);
  write('dist/lib.js', `${padding}export const unused = () => 1;`);
  check(/Uncovered functions in .*lib.js at lines 21001/);
  write('tests/check.test.mjs', 'export {};');
  rmSync(join(root, 'dist', 'lib.js'));
  check(/No executable modules/);
} finally {
  rmSync(root, { recursive: true, force: true });
}
