import { expect, test } from './bundled.mjs';

// Each string is an ordered pair of sibling lists. Row b stays live throughout.
const move =
  (control) =>
  (...steps) =>
  async ({ page, mount }) => {
    await mount('<main></main>', { log: '' });
    const snapshots = await page.evaluate(
      async ({ steps, control }) => {
        const { app } = window;
        const patch = async (order, version) => {
          const elements = order
            .split('|')
            .map(
              (group, i) =>
                `<section id="group${i}">${[...group]
                  .map(
                    (id) =>
                      `<article id="${id}">${control}<button data-on:click="$log+='${id}${version}'">Add</button></article>`,
                  )
                  .join('')}</section>`,
            )
            .join('');
          app.runtime.handle('patch-elements', { selector: 'main', mode: 'inner', elements });
          await Promise.resolve();
        };
        await patch('ab|cd', 0);
        const editor = document.querySelector('#b').firstElementChild;
        editor.focus();
        if (editor.type === 'checkbox') editor.checked = true;
        else if (editor.localName === 'select') editor.value = 'draft';
        else {
          editor.value = 'draft';
          editor.setSelectionRange(1, 4, 'backward');
        }
        const rows = () => Array.from(document.querySelectorAll('article'));
        const result = [];
        for (const [i, order] of steps.entries()) {
          const old = rows();
          await patch(order, i + 1);
          await patch(order, i + 1);
          app.$.log = '';
          for (const row of old) if (!row.isConnected) row.lastElementChild.click();
          for (const row of rows()) row.lastElementChild.click();
          result.push({
            groups: Array.from(document.querySelectorAll('section'), (group) =>
              Array.from(group.children, (r) => r.id).join(''),
            ).join('|'),
            identity: old.every((row) =>
              order.includes(row.id) ? document.getElementById(row.id) === row : !row.isConnected,
            ),
            focused: document.activeElement === editor && document.querySelector('#b').firstElementChild === editor,
            draft: editor.type === 'checkbox' ? editor.checked : editor.value,
            selection:
              editor.selectionStart == null
                ? null
                : [editor.selectionStart, editor.selectionEnd, editor.selectionDirection],
            log: app.$.log,
          });
        }
        return result;
      },
      { steps, control },
    );
    expect(snapshots).toEqual(
      steps.map((groups, i) => ({
        groups,
        identity: true,
        focused: true,
        draft: control.includes('checkbox') ? true : 'draft',
        selection: control === '<input>' || control.startsWith('<textarea') ? [1, 4, 'backward'] : null,
        log: [...groups.replace('|', '')].map((id) => id + (i + 1)).join(''),
      })),
    );
  };
const text = move('<input>');
const multiline = move('<textarea></textarea>');
const toggle = move('<input type="checkbox">');
const choice = move('<select><option>initial</option><option>draft</option></select>');
const scenarios = {
  transfer: ['a|bcd'],
  promote: ['cab|d'],
  exchange: ['ac|bd'],
  outside: ['db|ca'],
  swap: ['cd|ab'],
  mirror: ['ba|dc'],
  reverse: ['dc|ba'],
  right: ['|abcd'],
  left: ['abcd|'],
  interleave: ['acbd|'],
  split: ['abcd|', 'ad|bc'],
  cycle: ['da|bc', 'ab|cd'],
  drop: ['|b'],
  dropBoth: ['c|b'],
  prepend: ['a|ebcd'],
  insert: ['aeb|cfd'],
  filter: ['b|cd', 'dc|b'],
  refresh: ['a|b', 'ab|cd'],
  regroup: ['ef|gbh'],
  rotate: ['bc|da', 'cd|ab'],
  empty: ['|dcba', 'b|acd'],
  reverseNew: ['a|becd', 'a|dceb'],
  retire: ['abf|edc', 'db|ca'],
  rename: ['eb|fg', 'hi|bj'],
};

test('input selection after moving one row to a sibling', text(...scenarios.transfer));
test('input selection after moving to the start of the first group', text(...scenarios.promote));
test('input selection after trading adjacent rows between groups', text(...scenarios.exchange));
test('input selection after trading the outer pair', text(...scenarios.outside));
test('input selection after exchanging entire groups', text(...scenarios.swap));
test('input selection after reversing both groups', text(...scenarios.mirror));
test('input selection after reversing across groups', text(...scenarios.reverse));
test('input selection after emptying the first group', text(...scenarios.right));
test('input selection after emptying the last group', text(...scenarios.left));
test('input selection after interleaving rows into one group', text(...scenarios.interleave));
test('input selection after splitting a merged group again', text(...scenarios.split));
test('input selection after returning to the original order', text(...scenarios.cycle));
test('input selection after discarding every sibling of the edit', text(...scenarios.drop));
test('input selection after removing both edge rows', text(...scenarios.dropBoth));
test('input selection after adding a row before the moved edit', text(...scenarios.prepend));
test('input selection after inserting into both groups', text(...scenarios.insert));
test('input selection after filtering before a move', text(...scenarios.filter));
test('input selection after removing and recreating a former sibling', text(...scenarios.refresh));
test('input selection after moving into a group of new rows', text(...scenarios.regroup));
test('input selection after consecutive rotations', text(...scenarios.rotate));
test('input selection after refilling a previously empty group', text(...scenarios.empty));
test('input selection after reversing a newly populated group', text(...scenarios.reverseNew));
test('input selection after retiring a newly inserted neighbor', text(...scenarios.retire));
test('input selection after replacing every other key twice', text(...scenarios.rename));

test('textarea selection after moving one row to a sibling', multiline(...scenarios.transfer));
test('textarea selection after moving to the start of the first group', multiline(...scenarios.promote));
test('textarea selection after trading adjacent rows between groups', multiline(...scenarios.exchange));
test('textarea selection after trading the outer pair', multiline(...scenarios.outside));
test('textarea selection after exchanging entire groups', multiline(...scenarios.swap));
test('textarea selection after reversing both groups', multiline(...scenarios.mirror));
test('textarea selection after reversing across groups', multiline(...scenarios.reverse));
test('textarea selection after emptying the first group', multiline(...scenarios.right));
test('textarea selection after emptying the last group', multiline(...scenarios.left));
test('textarea selection after interleaving rows into one group', multiline(...scenarios.interleave));
test('textarea selection after splitting a merged group again', multiline(...scenarios.split));
test('textarea selection after returning to the original order', multiline(...scenarios.cycle));
test('textarea selection after discarding every sibling of the edit', multiline(...scenarios.drop));
test('textarea selection after removing both edge rows', multiline(...scenarios.dropBoth));
test('textarea selection after adding a row before the moved edit', multiline(...scenarios.prepend));
test('textarea selection after inserting into both groups', multiline(...scenarios.insert));
test('textarea selection after filtering before a move', multiline(...scenarios.filter));
test('textarea selection after removing and recreating a former sibling', multiline(...scenarios.refresh));
test('textarea selection after moving into a group of new rows', multiline(...scenarios.regroup));
test('textarea selection after consecutive rotations', multiline(...scenarios.rotate));
test('textarea selection after refilling a previously empty group', multiline(...scenarios.empty));
test('textarea selection after reversing a newly populated group', multiline(...scenarios.reverseNew));
test('textarea selection after retiring a newly inserted neighbor', multiline(...scenarios.retire));
test('textarea selection after replacing every other key twice', multiline(...scenarios.rename));

test('checked state after moving one row to a sibling', toggle(...scenarios.transfer));
test('checked state after moving to the start of the first group', toggle(...scenarios.promote));
test('checked state after trading adjacent rows between groups', toggle(...scenarios.exchange));
test('checked state after trading the outer pair', toggle(...scenarios.outside));
test('checked state after exchanging entire groups', toggle(...scenarios.swap));
test('checked state after reversing both groups', toggle(...scenarios.mirror));
test('checked state after reversing across groups', toggle(...scenarios.reverse));
test('checked state after emptying the first group', toggle(...scenarios.right));
test('checked state after emptying the last group', toggle(...scenarios.left));
test('checked state after interleaving rows into one group', toggle(...scenarios.interleave));
test('checked state after splitting a merged group again', toggle(...scenarios.split));
test('checked state after returning to the original order', toggle(...scenarios.cycle));
test('checked state after discarding every sibling of the edit', toggle(...scenarios.drop));
test('checked state after removing both edge rows', toggle(...scenarios.dropBoth));
test('checked state after adding a row before the moved edit', toggle(...scenarios.prepend));
test('checked state after inserting into both groups', toggle(...scenarios.insert));
test('checked state after filtering before a move', toggle(...scenarios.filter));
test('checked state after removing and recreating a former sibling', toggle(...scenarios.refresh));
test('checked state after moving into a group of new rows', toggle(...scenarios.regroup));
test('checked state after consecutive rotations', toggle(...scenarios.rotate));
test('checked state after refilling a previously empty group', toggle(...scenarios.empty));
test('checked state after reversing a newly populated group', toggle(...scenarios.reverseNew));
test('checked state after retiring a newly inserted neighbor', toggle(...scenarios.retire));
test('checked state after replacing every other key twice', toggle(...scenarios.rename));

test('selected option after moving one row to a sibling', choice(...scenarios.transfer));
test('selected option after moving to the start of the first group', choice(...scenarios.promote));
test('selected option after trading adjacent rows between groups', choice(...scenarios.exchange));
test('selected option after trading the outer pair', choice(...scenarios.outside));
test('selected option after exchanging entire groups', choice(...scenarios.swap));
test('selected option after reversing both groups', choice(...scenarios.mirror));
test('selected option after reversing across groups', choice(...scenarios.reverse));
test('selected option after emptying the first group', choice(...scenarios.right));
test('selected option after emptying the last group', choice(...scenarios.left));
test('selected option after interleaving rows into one group', choice(...scenarios.interleave));
test('selected option after splitting a merged group again', choice(...scenarios.split));
test('selected option after returning to the original order', choice(...scenarios.cycle));
test('selected option after discarding every sibling of the edit', choice(...scenarios.drop));
test('selected option after removing both edge rows', choice(...scenarios.dropBoth));
test('selected option after adding a row before the moved edit', choice(...scenarios.prepend));
test('selected option after inserting into both groups', choice(...scenarios.insert));
test('selected option after filtering before a move', choice(...scenarios.filter));
test('selected option after removing and recreating a former sibling', choice(...scenarios.refresh));
test('selected option after moving into a group of new rows', choice(...scenarios.regroup));
test('selected option after consecutive rotations', choice(...scenarios.rotate));
test('selected option after refilling a previously empty group', choice(...scenarios.empty));
test('selected option after reversing a newly populated group', choice(...scenarios.reverseNew));
test('selected option after retiring a newly inserted neighbor', choice(...scenarios.retire));
test('selected option after replacing every other key twice', choice(...scenarios.rename));
