import { expect, test } from './bundled.mjs';

// The same filter must see native event fields across delegation and shadow boundaries.
const route =
  (scope) =>
  (type, condition, match, miss) =>
  async ({ page, mount }) => {
    const modifier = scope === 'global' ? '__window' : scope === 'local' ? '__stop' : '';
    const handler = `data-on:${type}${modifier}="${condition} && $hits++"`;
    await mount(`<main ${scope === 'local' ? '' : handler}><span ${scope === 'local' ? handler : ''}></span></main>`, {
      hits: 0,
    });
    const result = await page.evaluate(
      async ({ type, match, miss, scope }) => {
        const main = document.querySelector('main');
        const target = main.firstElementChild;
        const EventType = type.startsWith('key')
          ? KeyboardEvent
          : type === 'wheel'
            ? WheelEvent
            : type.endsWith('input')
              ? InputEvent
              : type === 'compositionend'
                ? CompositionEvent
                : /click|mouse|contextmenu/.test(type)
                  ? MouseEvent
                  : CustomEvent;
        let bubbled = 0;
        document.addEventListener(type, () => bubbled++);
        if (scope === 'shadow') main.attachShadow({ mode: 'open' }).append(target);
        if (scope === 'global') document.body.append(target);
        await Promise.resolve();
        const fire = (init, composed = true) => {
          // Some engines force synthetic keyboard events to be composed.
          // Give the non-composed control the same filter inputs.
          const event =
            !composed && EventType === KeyboardEvent
              ? Object.assign(new Event(type, { bubbles: true, composed: false }), init)
              : new EventType(type, { bubbles: true, composed, ...init });
          target.dispatchEvent(event);
          return [window.app.$.hits, bubbled];
        };
        const states = [fire(miss)];
        if (scope === 'shadow') states.push(fire(match, false));
        states.push(fire(match));
        if (scope === 'global') {
          main.remove();
          await Promise.resolve();
          states.push(fire(match));
          document.body.append(main);
        } else if (scope === 'parent') {
          target.replaceWith(document.createElement('i'));
          states.push(fire(match));
          main.append(target);
        }
        await Promise.resolve();
        window.app.apply();
        states.push(fire(match));
        return states;
      },
      { type, match, miss, scope },
    );
    expect(result).toEqual(
      {
        local: [
          [0, 0],
          [1, 0],
          [2, 0],
        ],
        parent: [
          [0, 1],
          [1, 2],
          [1, 2],
          [2, 3],
        ],
        shadow: [
          [0, 1],
          [0, 1],
          [1, 2],
          [2, 3],
        ],
        global: [
          [0, 1],
          [1, 2],
          [1, 3],
          [2, 4],
        ],
      }[scope],
    );
  };
const local = route('local');
const parent = route('parent');
const globalEvent = route('global');
const shadow = route('shadow');
const scenarios = {
  enter: ['keydown', "evt.key==='Enter' && !evt.shiftKey", { key: 'Enter' }, { key: 'Enter', shiftKey: true }],
  repeat: ['keydown', 'evt.repeat', { repeat: true }, {}],
  ime: ['keyup', 'evt.isComposing', { isComposing: true }, {}],
  numpad: ['keydown', 'evt.location===3', { location: 3 }, { location: 0 }],
  physical: [
    'keydown',
    "evt.code==='KeyS' && (evt.ctrlKey || evt.metaKey)",
    { code: 'KeyS', metaKey: true },
    { code: 'KeyS' },
  ],
  escape: ['keyup', "evt.key==='Escape'", { key: 'Escape' }, { key: 'Enter' }],
  shiftTab: ['keydown', "evt.key==='Tab' && evt.shiftKey", { key: 'Tab', shiftKey: true }, { key: 'Tab' }],
  space: ['keyup', "evt.code==='Space'", { code: 'Space' }, { code: 'Enter' }],
  alt: ['click', 'evt.altKey', { altKey: true }, {}],
  double: ['click', 'evt.detail===2', { detail: 2 }, { detail: 1 }],
  aux: ['auxclick', 'evt.button===1', { button: 1 }, { button: 2 }],
  drag: ['mousemove', 'evt.buttons===1', { buttons: 1 }, {}],
  context: ['contextmenu', 'evt.button===2', { button: 2 }, {}],
  offset: ['mousedown', 'evt.clientX>10', { clientX: 11 }, { clientX: 10 }],
  wheel: ['wheel', 'evt.deltaY<0', { deltaY: -1 }, { deltaY: 1 }],
  pinch: ['wheel', 'evt.ctrlKey', { ctrlKey: true }, {}],
  insert: [
    'beforeinput',
    "evt.inputType==='insertFromPaste'",
    { inputType: 'insertFromPaste' },
    { inputType: 'insertText' },
  ],
  erase: [
    'input',
    "evt.inputType==='deleteContentBackward'",
    { inputType: 'deleteContentBackward' },
    { inputType: 'insertText' },
  ],
  unicode: ['input', "evt.data==='語'", { data: '語' }, { data: 'a' }],
  finish: ['compositionend', "evt.data==='猫'", { data: '猫' }, { data: '' }],
  nested: ['item-ready', 'evt.detail.user.id===2', { detail: { user: { id: 2 } } }, { detail: { user: { id: 1 } } }],
  zero: ['progress-update', 'evt.detail===0', { detail: 0 }, { detail: null }],
  tuple: ['order.saved', "evt.detail[1]==='done'", { detail: [1, 'done'] }, { detail: [1, 'new'] }],
  cancel: ['before-save', 'evt.cancelable', { cancelable: true }, { cancelable: false }],
};

test('stop bubbling and filter unmodified Enter', local(...scenarios.enter));
test('stop bubbling and filter held key', local(...scenarios.repeat));
test('stop bubbling and filter composition key', local(...scenarios.ime));
test('stop bubbling and filter numeric keypad', local(...scenarios.numpad));
test('stop bubbling and filter physical shortcut', local(...scenarios.physical));
test('stop bubbling and filter Escape release', local(...scenarios.escape));
test('stop bubbling and filter reverse tab', local(...scenarios.shiftTab));
test('stop bubbling and filter space key', local(...scenarios.space));
test('stop bubbling and filter alternate activation', local(...scenarios.alt));
test('stop bubbling and filter second click', local(...scenarios.double));
test('stop bubbling and filter middle button', local(...scenarios.aux));
test('stop bubbling and filter drag with primary button', local(...scenarios.drag));
test('stop bubbling and filter context menu', local(...scenarios.context));
test('stop bubbling and filter horizontal threshold', local(...scenarios.offset));
test('stop bubbling and filter wheel direction', local(...scenarios.wheel));
test('stop bubbling and filter zoom gesture', local(...scenarios.pinch));
test('stop bubbling and filter paste operation', local(...scenarios.insert));
test('stop bubbling and filter backspace operation', local(...scenarios.erase));
test('stop bubbling and filter composed character', local(...scenarios.unicode));
test('stop bubbling and filter composition commit', local(...scenarios.finish));
test('stop bubbling and filter nested payload', local(...scenarios.nested));
test('stop bubbling and filter zero payload', local(...scenarios.zero));
test('stop bubbling and filter tuple payload', local(...scenarios.tuple));
test('stop bubbling and filter cancelable custom event', local(...scenarios.cancel));

test('delegate across detachment for unmodified Enter', parent(...scenarios.enter));
test('delegate across detachment for held key', parent(...scenarios.repeat));
test('delegate across detachment for composition key', parent(...scenarios.ime));
test('delegate across detachment for numeric keypad', parent(...scenarios.numpad));
test('delegate across detachment for physical shortcut', parent(...scenarios.physical));
test('delegate across detachment for Escape release', parent(...scenarios.escape));
test('delegate across detachment for reverse tab', parent(...scenarios.shiftTab));
test('delegate across detachment for space key', parent(...scenarios.space));
test('delegate across detachment for alternate activation', parent(...scenarios.alt));
test('delegate across detachment for second click', parent(...scenarios.double));
test('delegate across detachment for middle button', parent(...scenarios.aux));
test('delegate across detachment for drag with primary button', parent(...scenarios.drag));
test('delegate across detachment for context menu', parent(...scenarios.context));
test('delegate across detachment for horizontal threshold', parent(...scenarios.offset));
test('delegate across detachment for wheel direction', parent(...scenarios.wheel));
test('delegate across detachment for zoom gesture', parent(...scenarios.pinch));
test('delegate across detachment for paste operation', parent(...scenarios.insert));
test('delegate across detachment for backspace operation', parent(...scenarios.erase));
test('delegate across detachment for composed character', parent(...scenarios.unicode));
test('delegate across detachment for composition commit', parent(...scenarios.finish));
test('delegate across detachment for nested payload', parent(...scenarios.nested));
test('delegate across detachment for zero payload', parent(...scenarios.zero));
test('delegate across detachment for tuple payload', parent(...scenarios.tuple));
test('delegate across detachment for cancelable custom event', parent(...scenarios.cancel));

test('release and rebind window listener for unmodified Enter', globalEvent(...scenarios.enter));
test('release and rebind window listener for held key', globalEvent(...scenarios.repeat));
test('release and rebind window listener for composition key', globalEvent(...scenarios.ime));
test('release and rebind window listener for numeric keypad', globalEvent(...scenarios.numpad));
test('release and rebind window listener for physical shortcut', globalEvent(...scenarios.physical));
test('release and rebind window listener for Escape release', globalEvent(...scenarios.escape));
test('release and rebind window listener for reverse tab', globalEvent(...scenarios.shiftTab));
test('release and rebind window listener for space key', globalEvent(...scenarios.space));
test('release and rebind window listener for alternate activation', globalEvent(...scenarios.alt));
test('release and rebind window listener for second click', globalEvent(...scenarios.double));
test('release and rebind window listener for middle button', globalEvent(...scenarios.aux));
test('release and rebind window listener for drag with primary button', globalEvent(...scenarios.drag));
test('release and rebind window listener for context menu', globalEvent(...scenarios.context));
test('release and rebind window listener for horizontal threshold', globalEvent(...scenarios.offset));
test('release and rebind window listener for wheel direction', globalEvent(...scenarios.wheel));
test('release and rebind window listener for zoom gesture', globalEvent(...scenarios.pinch));
test('release and rebind window listener for paste operation', globalEvent(...scenarios.insert));
test('release and rebind window listener for backspace operation', globalEvent(...scenarios.erase));
test('release and rebind window listener for composed character', globalEvent(...scenarios.unicode));
test('release and rebind window listener for composition commit', globalEvent(...scenarios.finish));
test('release and rebind window listener for nested payload', globalEvent(...scenarios.nested));
test('release and rebind window listener for zero payload', globalEvent(...scenarios.zero));
test('release and rebind window listener for tuple payload', globalEvent(...scenarios.tuple));
test('release and rebind window listener for cancelable custom event', globalEvent(...scenarios.cancel));

test('respect composed boundary for unmodified Enter', shadow(...scenarios.enter));
test('respect composed boundary for held key', shadow(...scenarios.repeat));
test('respect composed boundary for composition key', shadow(...scenarios.ime));
test('respect composed boundary for numeric keypad', shadow(...scenarios.numpad));
test('respect composed boundary for physical shortcut', shadow(...scenarios.physical));
test('respect composed boundary for Escape release', shadow(...scenarios.escape));
test('respect composed boundary for reverse tab', shadow(...scenarios.shiftTab));
test('respect composed boundary for space key', shadow(...scenarios.space));
test('respect composed boundary for alternate activation', shadow(...scenarios.alt));
test('respect composed boundary for second click', shadow(...scenarios.double));
test('respect composed boundary for middle button', shadow(...scenarios.aux));
test('respect composed boundary for drag with primary button', shadow(...scenarios.drag));
test('respect composed boundary for context menu', shadow(...scenarios.context));
test('respect composed boundary for horizontal threshold', shadow(...scenarios.offset));
test('respect composed boundary for wheel direction', shadow(...scenarios.wheel));
test('respect composed boundary for zoom gesture', shadow(...scenarios.pinch));
test('respect composed boundary for paste operation', shadow(...scenarios.insert));
test('respect composed boundary for backspace operation', shadow(...scenarios.erase));
test('respect composed boundary for composed character', shadow(...scenarios.unicode));
test('respect composed boundary for composition commit', shadow(...scenarios.finish));
test('respect composed boundary for nested payload', shadow(...scenarios.nested));
test('respect composed boundary for zero payload', shadow(...scenarios.zero));
test('respect composed boundary for tuple payload', shadow(...scenarios.tuple));
test('respect composed boundary for cancelable custom event', shadow(...scenarios.cancel));
