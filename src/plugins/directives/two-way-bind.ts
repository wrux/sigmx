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
export const bind = dir('bind', 0, ({ el, key, value, cased, mods, store, listen, effect }: Field) => {
  const path = key ? cased() : value.trim();
  const current = () => store.get(path);
  const asNumber = (s: string) => (typeof current() === 'number' ? +s : s);
  const type = el.localName === 'input' && el.type;
  // Defaults: a field with `el.value`, synced on `input`.
  let events = ['input'];
  let read = (): unknown => el.value;
  const valued = (v: unknown) => {
    // A number field mid-entry ('-', '1e') reads as '' with badInput; do not wipe what the user is typing.
    if (str(v) !== el.value && !el.validity?.badInput) el.value = str(v);
  };
  let write = valued;

  if (type === 'checkbox') {
    const own = el.value !== 'on';
    read = () => {
      const cur = current();
      // A group adds or drops its own value; Set keeps the order and drops duplicates.
      return Array.isArray(cur)
        ? [...new Set(el.checked ? [...cur, el.value] : cur.filter((x) => x !== el.value))]
        : own
          ? el.checked
            ? el.value
            : ''
          : el.checked;
    };
    write = (v) => {
      el.checked = Array.isArray(v) ? v.includes(el.value) : own ? v === el.value : !!v;
    };
  } else if (type === 'radio') {
    el.name ||= path;
    read = () => (el.checked ? asNumber(el.value) : current());
    write = (v) => {
      el.checked = String(v) === el.value;
    };
  } else if (type === 'file') {
    return listen(el, 'change', () =>
      Promise.all(
        [...(el.files as FileList)].map(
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
      ).then((files) => store.set(path, files)),
    );
  } else if (type === 'number' || type === 'range') read = () => el.value && +el.value;
  else if (type) {
    // any other input keeps the defaults
  } else if (el.localName === 'select') {
    events = ['change'];
    read = () => (el.multiple ? [...el.selectedOptions].map((o) => asNumber(o.value)) : asNumber(el.value));
    write = (v) => {
      if (!el.multiple) return valued(v);
      for (const o of el.options) o.selected = Array.isArray(v) && v.map(String).includes(o.value);
    };
  } else if ('value' in (el as Element)) events.push('change');
  else {
    events = ['change'];
    read = () => el.getAttribute('value');
    write = (v) => el.setAttribute('value', str(v));
  }

  if (!store.has(path)) {
    const initial = read();
    if (initial !== '') store.set(path, initial); // undefined and null (nothing to seed) set nothing
  }
  const sync = () => store.set(path, read());
  for (const t of [...(mods.get('event') ?? events), 'sigmx-prop-change']) listen(el, t, sync);
  effect(() => write(current())); // undefined (removed signal) clears the field
});
