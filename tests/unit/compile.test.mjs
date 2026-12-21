import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile, compileBody, functionCompiler, runtimeExpressions, transform } from '../../dist/kernel/compile.js';
import { generateTable } from '../../dist/kernel/precompile.js';
import { precompiled } from '../../dist/kernel/precompiled.js';
import { createStore } from '../../dist/kernel/state.js';

test('transform rewrites signals and actions in code only', () => {
  assert.equal(transform('$count++'), '$.count++');
  assert.equal(transform('$user.name + "$not" + \'$no\''), '$.user.name + "$not" + \'$no\'');
  assert.equal(transform('`hi ${$name} and ${$a.b + `${$c}`}`'), '`hi ${$.name} and ${$.a.b + `${$.c}`}`');
  assert.equal(transform("$['a-b'] + $.x + obj.$y + $$z + a$b + $1"), "$['a-b'] + $.x + obj.$y + $$z + a$b + $1");
  assert.equal(transform('[...$items, $n]'), '[...$.items, $.n]', 'spread is not a member access');
  assert.equal(transform("@post('/x', {a: '@nope('})"), "__a.post('/x', {a: '@nope('})");
  assert.equal(transform('a@b.com + @ fit(1)'), 'a@b.com + @ fit(1)');
  assert.equal(transform('`x=${@fit($n)} ${"@not("}`'), '`x=${__a.fit($.n)} ${"@not("}`');
  assert.equal(transform("`${ '}' + $a }`"), "`${ '}' + $.a }`", 'a brace inside a string inside a hole');
  assert.equal(
    transform("$a.replace(/'/g, '') + $b"),
    "$.a.replace(/'/g, '') + $.b",
    'a regex literal is not a string',
  );
  assert.equal(transform('/$x/.test($a)'), '/$x/.test($.a)', 'no rewriting inside a regex');
  assert.equal(transform('$a / $b / 2'), '$.a / $.b / 2', 'division is not a regex');
  assert.equal(transform('$a // trailing\n+ $b'), '$.a \n+ $.b');
  assert.equal(transform('$_draft.x'), '$._draft.x');
});

test('compile returns an expression value, the last statement value, or runs statements', () => {
  const s = createStore();
  s.set('n', 2);
  const one = compile(functionCompiler, '$n * 2', ['el', 'evt']);
  assert.equal(one(s.$, {}, null, null), 4);
  assert.equal(compile(functionCompiler, '$n = 5; $n + 1', ['el', 'evt'])(s.$, {}, null, null), 6);
  compile(functionCompiler, 'if ($n > 1) { $n = 7 }', ['el', 'evt'])(s.$, {}, null, null);
  assert.equal(s.get('n'), 7);
  assert.equal(compile(functionCompiler, 'patch.n + el', ['el', 'evt', 'patch'])(s.$, {}, 1, null, { n: 2 }), 3);
  const act = compile(functionCompiler, "@post('/u', $n)", ['el', 'evt']);
  assert.deepEqual(act(s.$, { post: (...a) => a }, null, null), ['/u', 7]);
  assert.equal(compile(functionCompiler, '$n * 2', ['el', 'evt']), one, 'cached');
});

test('compiled bodies are strict: a typo throws instead of creating a global', () => {
  const s = createStore();
  s.set('count', 1);
  assert.throws(() => compile(functionCompiler, 'cuont = 1', ['el', 'evt'])(s.$, {}, null, null), ReferenceError);
  assert.equal(globalThis.cuont, undefined);
  const [body] = compileBody(functionCompiler, '$count', ['el', 'evt']);
  assert.match(body, /^"use strict";/);
});

test('unterminated nested templates do not consume later compilations', () => {
  assert.throws(() => compile(functionCompiler, '`x ${`unfinished', []), SyntaxError);
  assert.equal(compile(functionCompiler, '`valid`', [])({}, {}), 'valid');
});

test('comments preserve token boundaries and all JavaScript line terminators', async () => {
  const expressions = [
    'typeof/**/$n',
    '$n +/* @unused() */+2',
    '$n -/**/-2',
    '(() => { return/*$ignored*/$n })()',
    '({"$n": 1})./**/$n',
    '`value=${typeof/**/$n}`',
    ...['\n', '\r', '\r\n', '\u2028', '\u2029'].flatMap((end) => [
      `$n// @unused() ${end}+ 4`,
      `(() => { return/* ignored ${end} */ 42 })()`,
    ]),
  ];
  const params = ['el', 'evt'];
  const code = generateTable(expressions.map((src) => ({ src, params })));
  const { table } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
  const store = createStore();
  store.set('n', 3);
  for (const src of expressions) {
    const expected = Function('$n', `"use strict";return (${src}\n)`)(3);
    assert.equal(compile(functionCompiler, src, params)(store.$, {}), expected, src);
    assert.equal(precompiled(table)(src, params)(store, {}), expected, src);
  }
});

test('invalid comments and separated numeric tokens cannot execute a partial expression', async () => {
  const params = ['el', 'evt'];
  assert.throws(() => transform(`1${'/* '.repeat(10000)}`), /Unterminated comment/);
  const invalid = ['1/**/2', '$n++/*', '$n++/*/', '$n++ /* unfinished', '$n++ /*\n@unused()'];
  const code = generateTable(invalid.map((src) => ({ src, params })));
  const { table } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
  assert.deepEqual(Object.keys(table), []);
  for (const src of invalid) assert.throws(() => compile(functionCompiler, src, params), SyntaxError, src);
});

test('a trailing semicolon preserves the final expression across both compilers', async () => {
  const items = [
    ['1; 2;', 2],
    ['$n++; $n; // done', 2],
    ["$n++; 'a;b';; /* done */", 'a;b'],
    ['$n++; /;/.test(";");', true],
    ['$n++; `a;${$n};`;', 'a;2;'],
    ['$n++; (() => { const n = $n; return n + 1; })();', 3],
    ['for (let i=0; i<2; i++) $n++; $n;', 3],
    ['if ($n) { $n++; }', undefined],
    ['if ($n);', undefined],
    ['const do仕事 = 4; do仕事;', 4],
    ['const if$ = 7; if$;', 7],
    ['$n = @inc($n); $n;', 2],
    [';;', undefined],
  ];
  const params = ['el', 'evt'];
  const code = generateTable(items.map(([src]) => ({ src, params })));
  const { table } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
  for (const [src, expected] of items) {
    for (const lookup of [runtimeExpressions(functionCompiler), precompiled(table)]) {
      const store = createStore();
      store.set('n', 1);
      assert.equal(lookup(src, params)(store, { inc: (n) => n + 1 }), expected, src);
    }
  }
});

test('literal and nested semicolons do not cause speculative compilations', () => {
  for (const value of ['";"', '/;/.source', '`a;b`', '(()=>{let a=1;return a})()', JSON.stringify(';'.repeat(1024))]) {
    let calls = 0;
    const [, fn] = compileBody(
      (params, body) => {
        calls++;
        return functionCompiler(params, body);
      },
      `$n++; ${value}`,
      [],
    );
    assert.equal(fn({ n: 1 }, {}), Function(`return (${value})`)());
    assert.equal(calls, 1, value);
  }
});

test('division after updates and keyword properties keeps signal and action operands', async () => {
  const items = [
    ['$n++ / $d', 4, 9],
    ['$n--/**/ / $d / 2', 2, 7],
    ['$n++ / @divisor(); $n', 9, 9],
    ['$return / $d', 3, 8],
    ['$item.in / $d', 5, 8],
    ['$item?.of / $d', 6, 8],
    ['$item . /* gap */ new / $d', 7, 8],
    ['const 名前in = 16; 名前in / $d', 8, 8],
    ['const of = 16; of / $d', 8, 8],
    ['$n / /[$z]/.test($letter)', Infinity, 8],
    ['@matches(/[$z]/, $letter)', false, 8],
    ['$n+++ /[$z]/.test($letter)', 8, 9],
    ["(() => { for (const v of /[$z]/.exec('z')) return v })()", 'z', 8],
  ];
  const params = ['el', 'evt'];
  const code = generateTable(items.map(([src]) => ({ src, params })));
  const { table } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
  const actions = { divisor: () => 2, matches: (re, s) => re.test(s) };
  for (const [src, expected, n] of items) {
    for (const lookup of [runtimeExpressions(functionCompiler), precompiled(table)]) {
      const store = createStore();
      store.merge({ n: 8, d: 2, return: 6, item: { in: 10, of: 12, new: 14 }, letter: '.' });
      assert.equal(lookup(src, params)(store, actions), expected, src);
      assert.equal(store.get('n'), n, src);
    }
  }
});
