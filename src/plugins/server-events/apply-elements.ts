import { dom, methods } from '../../lib/dom.js';
import { srv } from '../def.js';
import { activateScripts, fresh, isEl, morph, morphInner, syncAttributes, watchSelect } from './morph.js';

/** Server event `patch-elements`: `elements <html>`, `selector`, `mode`. */
export const applyElements = srv('patch-elements', (runtime, { elements = '', selector = '', mode = 'outer' }) => {
  const o = { ignoreAttr: runtime.attr('ignore-morph'), preserveAttr: runtime.attr('preserve-attr') };
  if (/^\s*<(?:!doctype|html|head|body)[\s>]/i.test(elements)) {
    const { documentElement, head, body } = new DOMParser().parseFromString(elements, 'text/html');
    if (/<html[\s>]/i.test(elements)) syncAttributes(document.documentElement, documentElement);
    // Reuse equal nodes in incoming order: CSS precedence depends on it.
    if (head.childNodes.length || /<head[\s>]/i.test(elements)) {
      const live = document.head;
      const old = [...live.children];
      for (const node of head.children) {
        const i = old.findIndex((n) => n.isEqualNode(node));
        const before = old[0] ?? null;
        if (i < 0) fresh(node, (n) => live.insertBefore(n, before));
        else {
          const [match] = old.splice(i, 1);
          if (i) live.insertBefore(match, before);
        }
      }
      for (const n of old) n.remove();
    }
    morph(document.body, body, o);
    return;
  }
  const swap = mode === 'outer' || mode === 'replace';
  const tpl = document.createElement('template');
  tpl.innerHTML = mode === 'outer' ? elements.trim() : elements;
  const parsed = tpl.content;
  /** Put `nodes` (the children of `content`) at `t` per `mode`; a lone element in outer mode is morphed rather than swapped. */
  const patch = (t: Element, nodes: Node[], content?: DocumentFragment) => {
    if (mode === 'outer' && isEl(nodes[0]) && !nodes[1]) morph(t, nodes[0] as Element, o);
    else if (mode === 'inner') morphInner(t, content as DocumentFragment, o);
    else {
      const check = watchSelect(t);
      (methods(t) as any)[swap ? 'replaceWith' : mode].call(t, ...nodes);
      check?.();
      for (const n of nodes) activateScripts(n);
    }
  };
  if (selector)
    for (const t of document.querySelectorAll(selector)) {
      const c = parsed.cloneNode(true) as DocumentFragment;
      patch(t, [...c.childNodes], c); // `remove` ignores the nodes it is given
    }
  else {
    if (!swap) throw new Error('13'); // this mode needs a selector
    for (const child of [...parsed.children]) {
      const id = dom(child, 'getAttribute', 'id');
      const target = id && document.getElementById(id);
      if (target) patch(target, [child]);
    }
  }
});
