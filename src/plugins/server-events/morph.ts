import { dom } from '../../lib/dom.js';
import { renders } from '../def.js';

// Id-aware DOM morphing: update `target` in place to match `next`, keeping elements whose ids
// appear in both trees (and their state: focus, input values, scroll) instead of recreating them.

export type MorphOptions = {
  /** Attribute that marks a subtree to leave alone when present on both sides. */
  ignoreAttr?: string;
  /** Attribute listing space-separated attribute names to keep from the old element. */
  preserveAttr?: string;
};

/** @internal `_keep` maps each id to the old element to reuse in the new tree. */
type Ctx = {
  _root: Element;
  _scroll?: Map<Element, number[]>;
  _select?: Map<HTMLSelectElement, () => void>;
  _keep: Map<string, Element>;
  _ignore: string;
  _preserve: string;
};

/** Scripts `activateScripts` created, so a second pass over the same tree does not run them again. */
const ran = new WeakSet<Node>();
export const isEl = (n: Node | null): n is Element => n?.nodeType === 1;

/** Scripts inserted through the DOM do not execute; replace them with fresh copies that do. */
export const activateScripts = (root: Node): void => {
  if (!isEl(root)) return;
  for (const old of [root, ...dom(root, 'querySelectorAll', 'script')] as HTMLScriptElement[]) {
    if (old.localName !== 'script' || ran.has(old)) continue;
    const s = document.createElement('script');
    syncAttributes(s, old);
    s.text = old.text;
    ran.add(s);
    old.replaceWith(s);
  }
};

/** Import `b` into the document, `insert` it, and run its scripts. */
export const fresh = (b: Node, insert: (n: Node) => void): void => {
  const n = document.importNode(b, true);
  insert(n);
  activateScripts(n);
};

// Read the attribute directly: <input name="id"> shadows form.id.
const id = (n: Node) => (isEl(n) && dom(n, 'getAttribute', 'id')) || '';
const idsIn = (n: ParentNode) => [...dom(n, 'querySelectorAll', '[id]')].filter(id);

const hasKeptChild = (n: Node, ctx: Ctx) => isEl(n) && idsIn(n).some((e) => ctx._keep.has(id(e)));

// isEqualNode does not compare the separate DocumentFragment owned by a template.
const unchanged = (a: Node, b: Node) =>
  a === b ||
  (dom(a, 'isEqualNode', b) && !(isEl(a) && (a.localName === 'template' || dom(a, 'querySelector', 'template'))));

const notify = (el: Element) => el.dispatchEvent(new Event('sigmx-prop-change', { bubbles: true }));

/** @internal Compare the owning field once per patch, including direct option and group patches. */
export const watchSelect = (target: Element, ctx?: Ctx) => {
  const el = Element.prototype.closest.call(target, 'select') as HTMLSelectElement | null;
  if (!el || ctx?._select?.has(el)) return;
  const read = () => JSON.stringify([el.multiple, Array.from(el.selectedOptions, (o) => o.value)]);
  const before = read();
  const check = () => {
    if (before !== read() && (!ctx || target === ctx._root || dom(ctx._root, 'contains', el))) notify(el);
  };
  if (ctx) {
    ctx._select ??= new Map();
    ctx._select.set(el, check);
  }
  return check;
};

// Text-like types share a binding. Revealing a password must not publish a pending edit.
const bindingType = (type: string) =>
  type === 'number' || type === 'range' ? 'number' : ['checkbox', 'radio', 'file'].includes(type) ? type : '';

const morphNode = (a: Node, b: Node, ctx: Ctx): void => {
  if (a !== ctx._root && unchanged(a, b)) return;
  if (a.nodeName !== b.nodeName || (b as Element).localName === 'script')
    fresh(b, (n) => dom(a as ChildNode, 'replaceWith', n));
  else if (!isEl(a)) a.nodeValue = b.nodeValue;
  else if (!(dom(a, 'hasAttribute', ctx._ignore) && dom(b as Element, 'hasAttribute', ctx._ignore))) {
    const el = a as HTMLInputElement & Pick<HTMLOptionElement, 'selected'>;
    const next = b as typeof el;
    const tag = a.localName;
    const keep = (dom(next, 'getAttribute', ctx._preserve) ?? dom(a, 'getAttribute', ctx._preserve) ?? '').split(/\s+/);
    const differs = (name: string) =>
      !keep.includes(name) && dom(a, 'getAttribute', name) !== dom(next, 'getAttribute', name);
    const input = tag === 'input';
    // A new type can change the binding's shape, and range limits can clamp a dirty value.
    const type = input && el.type;
    const live = input && el.value;
    const value = input && next.type !== 'file' && differs('value');
    const checked = input && differs('checked');
    const text = tag === 'textarea' && !keep.includes('value') && el.defaultValue !== next.defaultValue;
    if (tag === 'select') watchSelect(a, ctx);
    const option = tag === 'option' && differs('selected');
    syncAttributes(a, next, keep);
    // The new type and constraints must be in force before assigning live values.
    if (value) el.value = next.getAttribute('value') ?? '';
    if (checked) el.checked = next.hasAttribute('checked');
    if (option) el.selected = next.hasAttribute('selected');
    if (text) el.value = next.defaultValue;
    let owned = false;
    for (const draw of renders.get(a) ?? []) if (draw()) owned = true;
    if (!owned) {
      if (tag === 'template') a.innerHTML = next.innerHTML;
      else morphChildren(a, b, ctx);
    }
    if (
      value ||
      checked ||
      text ||
      (type && (live !== el.value || (type !== el.type && bindingType(type) !== bindingType(el.type))))
    )
      notify(a);
  }
};

export const syncAttributes = (a: Element, b: Element, keep: string[] = []): void => {
  for (const name of new Set([...dom(a, 'getAttributeNames'), ...dom(b, 'getAttributeNames')])) {
    if (keep.includes(name)) continue;
    const attr = dom(b, 'getAttributeNode', name);
    if (!attr) {
      // Removing open alone can leave an invisible modal blocking the page.
      if (name === 'open' && a instanceof HTMLDialogElement) a.close();
      else dom(a, 'removeAttribute', name);
    } else if (dom(a, 'getAttribute', name) !== attr.value) {
      if (attr.namespaceURI) dom(a, 'setAttributeNS', attr.namespaceURI, name, attr.value);
      else dom(a, 'setAttribute', name, attr.value);
    }
  }
};

const morphChildren = (parent: Node, next: Node, ctx: Ctx): void => {
  let cur = parent.firstChild;
  for (const child of next.childNodes) {
    const key = id(child);
    let node: Node | null = ctx._keep.get(key) ?? null;
    // Drop obsolete leading rows before moving any survivors.
    while (cur && cur !== node) {
      const oldKey = id(cur);
      if (!oldKey || ctx._keep.has(oldKey) || hasKeptChild(cur, ctx)) break;
      const old = cur;
      cur = old.nextSibling;
      dom(old, 'remove');
    }
    // Defer a displaced row until its new position. Skip a longer prefix
    // only when the incoming list starts with a matching run (a rotation).
    if (node && cur && node === cur.nextSibling && ctx._keep.get(id(cur)) === cur) cur = cur.nextSibling;
    else if (
      child === next.firstChild &&
      node &&
      node !== cur &&
      node.parentNode === parent &&
      node.nextSibling &&
      child.nextSibling &&
      ctx._keep.get(id(child.nextSibling)) === node.nextSibling
    ) {
      let row = cur;
      let limit = parent.childNodes.length >> 1;
      while (row && row !== node && limit-- && ctx._keep.get(id(row)) === row) row = row.nextSibling;
      if (row === node) cur = row;
    }
    if (!node) {
      // A new key has no old match. Only unkeyed nodes need a sibling search.
      node = key ? null : cur;
      while (node && (node.nodeName !== child.nodeName || id(node))) node = node.nextSibling;
      if (!node) {
        if (!hasKeptChild(child, ctx)) {
          fresh(child, (n) => dom(parent, 'insertBefore', n, cur));
          continue;
        }
        node = document.importNode(child, false);
      }
    }
    if (node !== cur) {
      // The source field may be visited before or after this move.
      if (node.parentNode !== parent && (node.nodeName === 'OPTION' || node.nodeName === 'OPTGROUP'))
        watchSelect(node as Element, ctx);
      // Read scroll offsets together before moving nodes. Reading after each
      // insertion forces the browser to lay out the entire list again.
      if (node.parentNode && !ctx._scroll) {
        ctx._scroll = new Map();
        for (const el of dom(ctx._root, 'querySelectorAll', '*')) {
          const x = el.scrollLeft;
          const y = el.scrollTop;
          if (x || y) ctx._scroll.set(el, [x, y]);
        }
      }
      try {
        (parent as any).moveBefore(node, cur);
      } catch {
        dom(parent, 'insertBefore', node, cur);
      }
    }
    // A nested patch can pull the next sibling into this node. Read the
    // cursor afterwards, unless the node itself was replaced (a script).
    const after = node.nextSibling;
    morphNode(node, child, ctx);
    cur = node.parentNode === parent ? node.nextSibling : after;
  }
  while (cur) {
    const old = cur;
    cur = old.nextSibling;
    if (ctx._keep.get(id(old)) !== old) dom(old, 'remove');
  }
};

const entry =
  <N extends ParentNode>(step: (a: Node, b: Node, ctx: Ctx) => void) =>
  (target: Element, next: N, o: MorphOptions = {}): void => {
    if (unchanged(target, next)) return;
    const ignore = o.ignoreAttr ?? 'data-ignore-morph';
    // An ignored island owns its descendants. One-sided markers still allow a normal patch.
    const marker = `[${CSS.escape(ignore)}]`;
    const islands = dom(target, 'querySelector', marker) && dom(next as ParentNode, 'querySelector', marker);
    const visible = (n: ParentNode) =>
      idsIn(n).filter((e) => !islands || !(e.parentElement && dom(e.parentElement, 'closest', marker)));
    const wanted = new Map(visible(next).map((e) => [id(e), e.tagName]));
    // A shadow host is outside the patch when the target lives inside its shadow root.
    const active = (Node.prototype.getRootNode.call(target) as Document | ShadowRoot).activeElement;
    let focused = active;
    while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
    const ctx: Ctx = {
      _root: target,
      _keep: new Map(
        visible(target)
          .filter((e) => wanted.get(id(e)) === e.tagName)
          .map((e) => [id(e), e]),
      ),
      _ignore: ignore,
      _preserve: o.preserveAttr ?? 'data-preserve-attr',
    };
    watchSelect(target, ctx);
    step(target, next, ctx);
    ctx._select?.forEach((check) => {
      check();
    });
    ctx._scroll?.forEach(([x, y], el) => {
      el.scrollLeft = x;
      el.scrollTop = y;
    });
    // A fallback move can drop focus. Respect any new focus chosen by a patch handler.
    if (
      active &&
      active !== document.body &&
      document.activeElement === document.body &&
      Node.prototype.contains.call(target, active)
    )
      (focused as HTMLElement).focus({ preventScroll: true });
  };

export const morph = entry<Element>(morphNode);
export const morphInner = entry<ParentNode>(morphChildren);
