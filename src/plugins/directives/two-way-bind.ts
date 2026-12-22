import type { Ctx } from '../../kernel/contracts.js';
import { batch } from '../../kernel/reactive.js';
import { dir } from '../def.js';

/** Typed as an input (plus a select's options); the other kinds of element are told apart below. */
type Field = Ctx & { el: HTMLInputElement & Pick<HTMLSelectElement, 'options' | 'selectedOptions'> };

const str = (v: unknown) => String(v ?? '');

// Reset precedes the browser's default action. Snapshot membership (and the
// target, cleared after dispatch in shadow DOM), then read the whole group in a
// batch so writing one checkbox cannot overwrite a sibling before we read it.
type Fields = Map<() => void, Field>;
const resets = new WeakMap<Node, Fields>();
const onReset = (e: Event) => {
  const form = e.target;
  const fields = resets.get(e.currentTarget as Node) as Fields;
  const pending = new Set<() => void>();
  for (const [sync, { el, cleanup, report }] of fields) {
    if (el.form !== form) continue;
    const run = () => {
      done();
      if (!e.defaultPrevented && el.form === form) {
        try {
          sync();
        } catch (err) {
          report(err);
        }
      }
    };
    pending.add(run);
    const done = cleanup(() => {
      pending.delete(run);
      if (!pending.size) clearTimeout(timer);
    });
  }
  const flush = () => {
    for (const run of pending) run();
  };
  const timer = pending.size && setTimeout(() => batch(flush));
};

const trackReset = (ctx: Field, sync: () => void) => {
  const root = ctx.el.getRootNode();
  const fields: Fields = resets.get(root) ?? new Map();
  if (!fields.size) root.addEventListener('reset', onReset, true);
  fields.set(sync, ctx);
  resets.set(root, fields);
  ctx.cleanup(() => {
    fields.delete(sync);
    if (!fields.size) root.removeEventListener('reset', onReset, true);
  });
};

/**
 * Two-way binding: `bind:name` or `bind="name"`. Creates the signal from the element when missing.
 * Checkbox groups bind to arrays, radios to the checked value, `select multiple` to arrays.
 * `__event.change` picks the events to listen for.
 */
export const bind = dir('bind', 0, (ctx: Field) => {
  const { el, attr, key, value, cased, mods, store, listen, effect, cleanup } = ctx;
  const path = key ? cased() : value.trim();
  const current = () => store.get(path);
  const asNumber = (s: string) => (typeof current() === 'number' ? +s : s);
  // A morph can change the input type in place without remounting this binding.
  const input = el.localName === 'input';
  const select = el.localName === 'select';
  const type = () => input && el.type;
  if (type() === 'radio') el.name ||= path;
  const read = () => {
    const v = el.value;
    const t = type();
    if (t === 'checkbox') {
      const cur = current();
      if (Array.isArray(cur)) return [...new Set(el.checked ? [...cur, v] : cur.filter((x) => x !== v))];
      return v === 'on' ? el.checked : el.checked ? v : '';
    }
    if (t === 'radio') return el.checked ? asNumber(v) : current();
    if (t === 'number' || t === 'range') return v && +v;
    if (select) return el.multiple ? [...el.selectedOptions].map((o) => asNumber(o.value)) : asNumber(v);
    return v ?? el.getAttribute('value');
  };
  const write = (v: unknown) => {
    const t = type();
    if (t === 'checkbox')
      el.checked = Array.isArray(v) ? v.includes(el.value) : el.value === 'on' ? !!v : v === el.value;
    else if (t === 'radio') el.checked = String(v) === el.value;
    else if (select && el.multiple) {
      const selected = new Set(Array.isArray(v) ? v.map(String) : []);
      for (const o of el.options) {
        const on = selected.has(o.value);
        if (o.selected !== on) o.selected = on;
      }
    } else if (!('value' in (el as Element))) el.setAttribute('value', str(v));
    // Keep an incomplete number such as '-' or '1e' while the user is typing.
    else if (t !== 'file' && str(v) !== el.value && !el.validity?.badInput) el.value = str(v);
  };

  if (type() !== 'file' && !store.has(path)) {
    const initial = read();
    if (initial !== '') store.set(path, initial);
  }
  const events = input ? ['input'] : select || !('value' in (el as Element)) ? ['change'] : ['input', 'change'];
  const sync = (event?: Event) => {
    // Mutation observers dispose removed bindings only after a synchronous patch.
    if (el.getAttribute(attr) !== value) return;
    const t = type();
    // A completed reset calls sync directly, including when no radio is selected.
    if (t === 'file') {
      if (!event && !el.files?.length && current() !== undefined) store.set(path, []);
    } else if (!event && t === 'radio' && el.matches(':indeterminate')) store.set(path, '');
    else store.set(path, read());
  };
  for (const t of [...(mods.get('event') ?? events), 'sigmx-prop-change']) listen(el, t, sync);
  if ('form' in el) trackReset(ctx, sync);
  let version = 0;
  if (input)
    listen(el, 'change', () => {
      if (type() !== 'file') return;
      // Only the latest selection of a still-mounted binding may publish.
      const id = ++version;
      const done = cleanup(() => version++);
      const selected = [...(el.files as FileList)];
      const publish = (files: unknown[], error?: unknown) => {
        done();
        const live = el.files;
        if (
          id === version &&
          type() === 'file' &&
          live?.length === selected.length &&
          selected.every((f, i) => f === live[i])
        ) {
          store.set(path, files);
          if (error) throw error;
        }
      };
      return Promise.all(
        selected.map(
          (f) =>
            new Promise((resolve, reject) => {
              const r = new FileReader();
              r.onloadend = () => {
                // An empty file still has a data URL. A failed or aborted read does not.
                if (r.result === null) return reject(r.error ?? new DOMException('', 'AbortError'));
                resolve({
                  name: f.name,
                  type: f.type,
                  size: f.size,
                  contents: (r.result as string).split(',')[1],
                });
              };
              r.readAsDataURL(f);
            }),
        ),
      )
        .then(
          (files) => publish(files),
          (error) => publish([], error),
        )
        .catch(ctx.report);
    });
  effect(() => write(current()));
});
