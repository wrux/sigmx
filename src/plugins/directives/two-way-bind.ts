import type { Ctx } from '../../kernel/contracts.js';
import { dir } from '../def.js';

/** Typed as an input (plus a select's options); the other kinds of element are told apart below. */
type Field = Ctx & { el: HTMLInputElement & Pick<HTMLSelectElement, 'options' | 'selectedOptions'> };

const str = (v: unknown) => String(v ?? '');

/**
 * Two-way binding: `bind:name` or `bind="name"`. Creates the signal from the element when missing.
 * Checkbox groups bind to arrays, radios to the checked value, `select multiple` to arrays.
 * `__event.change` picks the events to listen for.
 */
export const bind = dir('bind', 0, ({ el, attr, key, value, cased, mods, store, listen, effect, cleanup }: Field) => {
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
  const sync = () => {
    // Mutation observers dispose removed bindings only after a synchronous patch.
    if (el.getAttribute(attr) === value && type() !== 'file') store.set(path, read());
  };
  for (const t of [...(mods.get('event') ?? events), 'sigmx-prop-change']) listen(el, t, sync);
  let version = 0;
  if (input)
    listen(el, 'change', () => {
      if (type() !== 'file') return;
      // Only the latest selection of a still-mounted binding may publish.
      const id = ++version;
      const done = cleanup(() => version++);
      const selected = [...(el.files as FileList)];
      return Promise.all(
        selected.map(
          (f) =>
            new Promise((resolve) => {
              const r = new FileReader();
              r.onloadend = () =>
                resolve({
                  name: f.name,
                  type: f.type,
                  size: f.size,
                  contents: (r.result as string | null)?.split(',')[1] ?? '',
                });
              r.readAsDataURL(f);
            }),
        ),
      ).then((files) => {
        done();
        const live = el.files;
        if (
          id === version &&
          type() === 'file' &&
          live?.length === files.length &&
          selected.every((f, i) => f === live[i])
        )
          store.set(path, files);
      });
    });
  effect(() => write(current()));
});
