import { computed, createStore, signal } from 'sigmx';
import { bind } from 'sigmx/plugins/directives/two-way-bind';
import { extractExpressions } from 'sigmx/precompile';
import { all } from 'sigmx/presets/all';

const [item] = extractExpressions('<i data-text="&copy!&NotEqualTilde;"></i>', [{ name: 'text' }]);
if (item.src !== '©!≂\u0338') throw new Error('installed precompiler is missing HTML reference data');

const count = signal(1);
const twice = computed(() => count.value * 2);
const store = createStore();
store.define('total', twice);
count.value = 3;
if (store.get('total') !== 6 || !all.includes(bind)) throw new Error('inconsistent installed modules');
twice.dispose();

// Check the declaration contract without executing invalid operations.
export function invalid() {
  // @ts-expect-error Computed values are read-only.
  twice.value = 4;
  // @ts-expect-error The build renames private fields.
  return count._v;
}
