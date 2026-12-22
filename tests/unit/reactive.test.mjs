import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  batch,
  computed,
  effect,
  flush,
  onSettled,
  rootEffect,
  signal,
  untracked,
} from '../../dist/kernel/reactive.js';

test('read-only work does not flush, while explicit flushes and writes without readers still settle', () => {
  const a = signal(0);
  let calls = 0;
  const off = onSettled(() => calls++);
  try {
    const stop = effect(() => a.value);
    batch(() => batch(() => a.value));
    a.value = 0;
    stop();
    assert.throws(
      () =>
        batch(() => {
          throw new Error('empty');
        }),
      /empty/,
    );
    assert.equal(calls, 0);
    batch(() => {
      a.value = 1;
      batch(() => {
        a.value = 2;
      });
      assert.equal(calls, 0);
    });
    assert.equal(calls, 1);
    batch(() => {
      flush();
      assert.equal(calls, 1);
    });
    assert.equal(calls, 2);
    flush();
    assert.equal(calls, 3);
  } finally {
    off();
  }
});

test('effect re-runs only when a dependency changes', () => {
  const a = signal(1);
  const b = signal(10);
  let runs = 0;
  effect(() => {
    a.value;
    runs++;
  });
  assert.equal(runs, 1);
  b.value = 11;
  assert.equal(runs, 1);
  a.value = 2;
  assert.equal(runs, 2);
  a.value = 2;
  assert.equal(runs, 2);
});

test('computed is lazy, cached, and does not cascade when its value is unchanged', () => {
  const n = signal(1);
  let computes = 0;
  const even = computed(() => {
    computes++;
    return n.value % 2 === 0;
  });
  assert.equal(computes, 0);
  let runs = 0;
  effect(() => {
    even.value;
    runs++;
  });
  assert.equal(computes, 1);
  n.value = 3; // still odd → even unchanged → effect must not re-run
  assert.equal(computes, 2);
  assert.equal(runs, 1);
  n.value = 4;
  assert.equal(runs, 2);
});

test('batch coalesces and untracked does not subscribe', () => {
  const a = signal(0),
    b = signal(0);
  let runs = 0;
  effect(() => {
    a.value;
    untracked(() => b.value);
    runs++;
  });
  batch(() => {
    a.value = 1;
    a.value = 2;
  });
  assert.equal(runs, 2);
  b.value = 5;
  assert.equal(runs, 2);
});

test('undefined errors stay errors and do not starve later effects', () => {
  const source = signal(false);
  const value = computed(() => {
    if (source.value) throw undefined;
    return 1;
  });
  const errors = [];
  const seen = [];
  effect(
    () => seen.push(value.value),
    (error) => errors.push(error),
  );
  effect(() => seen.push(source.value));

  source.value = true;
  assert.deepEqual(errors, [undefined]);
  assert.deepEqual(seen, [1, false, true]);
  source.value = false;
  assert.deepEqual(seen, [1, false, true, 1, false]);
});

test('dispose stops an effect and nested effects die with their parent run', () => {
  const a = signal(0),
    b = signal(0);
  let inner = 0;
  const stop = effect(() => {
    a.value;
    effect(() => {
      b.value;
      inner++;
    });
  });
  assert.equal(inner, 1);
  b.value = 1;
  assert.equal(inner, 2);
  a.value = 1; // parent re-runs, old inner disposed, new inner runs once
  assert.equal(inner, 3);
  b.value = 2;
  assert.equal(inner, 4);
  stop();
  b.value = 3;
  assert.equal(inner, 4);
});

test('the loop guard stops after 100000 queued runs and later flushes still work', () => {
  const a = signal(0);
  let runs = 0;
  const stop = effect(() => {
    a.value;
    runs++;
  });
  // Bound the source independently so disabling the guard in a mutation never hangs.
  const loop = signal(0);
  assert.throws(
    () =>
      effect(() => {
        if (loop.value < 100001) loop.value++;
      }),
    /Error: 2$/,
  );
  assert.equal(loop.peek(), 100001);
  a.value++;
  assert.equal(runs, 2);
  stop();
});

test('a constant computed runs once even with no tracked inputs and freezes on disposal', () => {
  let calls = 0;
  const once = computed(() => ++calls);
  assert.equal(once.value, 1);
  assert.equal(once.value, 1);
  const n = signal(1);
  const double = computed(() => n.value * 2);
  assert.equal(double.value, 2);
  n.value = 2;
  double.dispose();
  assert.equal(double.value, 2);
  n.value = 3;
  assert.equal(double.value, 2);
});

test('throwing and returning the very same object are distinct computed states', () => {
  const token = {};
  const fail = signal(false);
  const result = computed(() => {
    if (fail.value) throw token;
    return token;
  });
  const events = [];
  const stop = effect(
    () => events.push(['ok', result.value]),
    (e) => events.push(['error', e]),
  );
  fail.value = true;
  fail.value = false;
  assert.deepEqual(events, [
    ['ok', token],
    ['error', token],
    ['ok', token],
  ]);
  stop();
});

test('failed initialization releases the subscription and propagates the original error', () => {
  const source = signal(0);
  const error = new Error('initial');
  let calls = 0;
  assert.throws(
    () =>
      effect(() => {
        source.value;
        calls++;
        throw error;
      }),
    (e) => e === error,
  );
  source.value++;
  assert.equal(calls, 1);
});

test('flush reports the first failure by identity after other readers and settled callbacks', () => {
  const source = signal(false);
  const first = new Error('first');
  const events = [];
  const stops = [first, new Error('second')].map((error) =>
    effect(() => {
      if (source.value) throw error;
    }),
  );
  stops.push(
    effect(() => {
      if (source.value) events.push('reader');
    }),
  );
  stops.push(onSettled(() => events.push('settled')));
  try {
    assert.throws(
      () => {
        source.value = true;
      },
      (e) => e === first,
    );
    assert.deepEqual(events, ['reader', 'settled']);
  } finally {
    for (const stop of stops) stop();
  }
});

test('disposing a sibling during a run leaves the caller tracking subsequent reads', () => {
  const source = signal(0);
  const sibling = effect(() => {});
  const seen = [];
  const stop = effect(() => {
    sibling();
    seen.push(untracked(() => 10) + source.value);
  });
  source.value = 1;
  assert.deepEqual(seen, [10, 11]);
  stop();
});

test('root effects outlive their creating effect until explicitly stopped', () => {
  const source = signal(0);
  const seen = [];
  let release;
  const parent = effect(() => {
    release = rootEffect(() => seen.push(source.value));
  });
  parent();
  source.value = 1;
  release();
  source.value = 2;
  assert.deepEqual(seen, [0, 1]);
});

test('a write inside an effect does not recursively settle the queue', () => {
  const source = signal(0);
  const events = [];
  const stop = effect(() => {
    events.push(source.value);
    if (source.value === 1) source.value = 2;
  });
  const off = onSettled(() => events.push('settled'));
  try {
    source.value = 1;
    batch(() => source.value); // The inner write was already delivered.
    assert.deepEqual(events, [0, 1, 2, 'settled']);
  } finally {
    off();
    stop();
  }
});

// The distributed build mangles private field names. Probe its one subscriber
// set directly because silent retained effects cannot be detected by counting runs.
const subscribers = (source) => Object.values(source).find((field) => field instanceof Set);

for (const mode of ['direct', 'untracked', 'nested']) {
  test(`disposing a running effect through ${mode} code leaves no new subscriptions`, () => {
    const trigger = signal(false);
    const later = signal(0);
    const stop = effect(() => {
      if (!trigger.value) return;
      if (mode === 'direct') stop();
      else if (mode === 'untracked') untracked(stop);
      else effect(stop);
      later.value;
    });
    trigger.value = true;
    assert.equal(subscribers(trigger).size, 0);
    assert.equal(subscribers(later).size, 0);
  });
}

test('an already disposed owner cannot leave a new live child behind', () => {
  const trigger = signal(false);
  const source = signal(0);
  const seen = [];
  let child;
  const stop = effect(() => {
    if (trigger.value) {
      stop();
      child = effect(() => seen.push(source.value));
    }
  });
  trigger.value = true;
  source.value = 1;
  assert.deepEqual(seen, []);
  child();
  assert.equal(subscribers(source).size, 0);
});

test('multiple batched writes invalidate a computed subscriber chain only once', (t) => {
  const source = signal(0);
  const double = computed(() => source.value * 2);
  const seen = [];
  const stop = effect(() => seen.push(double.value));
  const walks = t.mock.method(subscribers(double), Symbol.iterator);
  batch(() => {
    for (let i = 1; i <= 100; i++) source.value = i;
  });
  assert.deepEqual(seen, [0, 200]);
  assert.equal(walks.mock.callCount(), 1);
  stop();
});

test('a truthy computed result keeps tracking a newly selected source', () => {
  const choose = signal(false);
  const a = signal('first');
  const b = signal('next');
  const value = computed(() => (choose.value ? b.value : a.value));
  assert.equal(value.value, 'first');
  choose.value = true;
  assert.equal(value.value, 'next');
  b.value = 'updated';
  assert.equal(value.value, 'updated');
});

test('disposal inside a computed stops tracking subsequent reads', () => {
  const later = signal(1);
  const value = computed(() => {
    value.dispose();
    return later.value;
  });
  assert.equal(value.value, 1);
  later.value = 2;
  assert.equal(value.value, 1);
  assert.equal(subscribers(later).size, 0);
});

test('a failing settled callback does not starve later callbacks or mask the first error', () => {
  const source = signal(false);
  const first = new Error('effect');
  const stop = effect(() => {
    if (source.value) throw first;
  });
  let calls = 0;
  const off = onSettled(() => {
    throw undefined;
  });
  const later = onSettled(() => calls++);
  try {
    assert.throws(
      () => {
        source.value = true;
      },
      (e) => e === first,
    );
    assert.throws(flush, (e) => e === undefined);
    assert.equal(calls, 2);
  } finally {
    off();
    later();
    stop();
  }
});

test('a failed initial effect still delivers its writes to other readers before returning', () => {
  const source = signal(0);
  const seen = [];
  const stop = effect(() => seen.push(source.value));
  try {
    assert.throws(
      () =>
        effect(() => {
          source.value = 1;
          throw new Error('startup');
        }),
      /startup/,
    );
    assert.deepEqual(seen, [0, 1]);
  } finally {
    stop();
    flush();
  }
});

for (const run of [effect, batch]) {
  test(`a failing reader cannot replace the initiating ${run.name} error`, () => {
    const source = signal(false);
    const stop = effect(() => {
      if (source.value) throw new Error('reader');
    });
    try {
      assert.throws(
        () =>
          run(() => {
            source.value = true;
            throw new Error('initiator');
          }),
        /initiator/,
      );
    } finally {
      stop();
    }
  });
}
