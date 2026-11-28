import { srv } from '../def.js';
import { activateScripts, fresh, isEl, morph, morphInner } from './morph.js';

/** Server event `patch-elements`: `elements <html>`, `selector`, `mode`. */
export const applyElements = srv('patch-elements', (runtime, { elements = '', selector = '', mode = 'outer' }) => {
  const o = { ignoreAttr: runtime.attr('ignore-morph'), preserveAttr: runtime.attr('preserve-attr') };
  if (/^\s*<(!doctype|html)[\s>]|<\/(html|head|body)>/i.test(elements)) {
    const { documentElement, head, body } = new DOMParser().parseFromString(elements, 'text/html');
    for (const { name, value } of documentElement.attributes) document.documentElement.setAttribute(name, value);
    // `<head>` children are matched by equality, not position: a stylesheet or meta that is already
    // present is left alone (no reload flash), missing ones are added, absent ones removed.
    if (head.childNodes.length) {
      const wanted = [...head.children];
      for (const old of [...document.head.children]) {
        const i = wanted.findIndex((n) => n.isEqualNode(old));
        if (i < 0) old.remove();
        else wanted.splice(i, 1);
      }
      for (const n of wanted) fresh(n, (c) => document.head.append(c));
    }
    morph(document.body, body, o);
    return;
  }
  const swap = mode === 'outer' || mode === 'replace';
  const tpl = document.createElement('template');
  tpl.innerHTML = elements;
  const parsed = tpl.content;
  /** Put `nodes` (the children of `content`) at `t` per `mode`; a lone element in outer mode is morphed rather than swapped. */
  const patch = (t: Element, nodes: Node[], content?: DocumentFragment) => {
    if (mode === 'outer' && isEl(nodes[0]) && !nodes[1]) morph(t, nodes[0] as Element, o);
    else if (mode === 'inner') morphInner(t, content as DocumentFragment, o);
    else {
      (t as any)[swap ? 'replaceWith' : mode](...nodes);
      for (const n of nodes) activateScripts(n);
    }
  };
  if (selector)
    for (const t of document.querySelectorAll(selector)) {
      const c = parsed.cloneNode(true) as DocumentFragment;
      patch(t, [...c.childNodes], c); // `remove` ignores the nodes it is given
    }
  else {
    if (!swap) throw new Error(`13 ${mode}`); // this mode needs a selector
    for (const child of [...parsed.children]) {
      const target = child.id && document.getElementById(child.id);
      if (target) patch(target, [child]);
    }
  }
});
