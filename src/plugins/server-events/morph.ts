// Id-aware DOM morphing: update `target` in place to match `next`, keeping elements whose ids
// appear in both trees (and their state: focus, input values, scroll) instead of recreating them.

export type MorphOptions = {
  /** Attribute that marks a subtree to leave alone when present on both sides. */
  ignoreAttr?: string;
  /** Attribute listing space-separated attribute names to keep from the old element. */
  preserveAttr?: string;
};

/** `_keep`: id → the old element to reuse wherever the new tree wants that id. */
type Ctx = { _keep: Map<string, Element>; _ignore: string; _preserve: string };

/** Scripts `activateScripts` created, so a second pass over the same tree does not run them again. */
const ran = new WeakSet<Node>();
export const isEl = (n: Node | null): n is Element => n?.nodeType === 1;

/** Scripts inserted through the DOM do not execute; replace them with fresh copies that do. */
export const activateScripts = (root: Node): void => {
  if (!isEl(root)) return;
  for (const old of [root, ...root.querySelectorAll('script')] as HTMLScriptElement[]) {
    if (old.localName !== 'script' || ran.has(old)) continue;
    const s = document.createElement('script');
    for (const { name, value } of old.attributes) s.setAttribute(name, value);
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

/** `n` itself (unless a fragment) and its descendants that carry a non-empty id. */
const idsIn = (n: ParentNode): Element[] =>
  [n, ...n.querySelectorAll('[id]')].filter((e) => (e as Element).id) as Element[];

const morphNode = (a: Node, b: Node, ctx: Ctx): void => {
  // A changed script must run again; patching its text or src in place would not execute it.
  if (a.nodeName !== b.nodeName || ((b as Element).localName === 'script' && !a.isEqualNode(b)))
    fresh(b, (n) => (a as ChildNode).replaceWith(n));
  else if (!isEl(a)) {
    if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue;
  } else if (!(a.hasAttribute(ctx._ignore) && (b as Element).hasAttribute(ctx._ignore))) {
    syncAttributes(a as any, b as any, ctx);
    if (a.localName === 'template') a.innerHTML = (b as Element).innerHTML;
    else if (!a.isEqualNode(b)) morphChildren(a, b, ctx);
  }
};

const syncAttributes = (a: any, b: any, ctx: Ctx): void => {
  const keep = new Set((b.getAttribute(ctx._preserve) ?? a.getAttribute(ctx._preserve) ?? '').split(/\s+/));
  let changed: unknown;
  // Live form state (what the user typed or ticked) is only overwritten when the server's
  // default actually changed, i.e. the *attribute* differs between old and new markup.
  // Only inputs have `checked` and only options have `selected`.
  for (const name of 'checked' in a
    ? a.type === 'file'
      ? []
      : ['value', 'checked']
    : 'selected' in a
      ? ['selected']
      : [])
    if (!keep.has(name) && a.getAttribute(name) !== b.getAttribute(name)) {
      a[name] = name === 'value' ? (b.getAttribute(name) ?? '') : b.hasAttribute(name);
      changed = 1;
    }
  if (a.localName === 'textarea' && !keep.has('value') && a.defaultValue !== b.defaultValue) {
    a.value = b.defaultValue;
    changed = 1;
  }
  for (const { name, value } of b.attributes)
    if (!keep.has(name) && a.getAttribute(name) !== value) a.setAttribute(name, value);
  for (const { name } of [...a.attributes]) if (!keep.has(name) && !b.hasAttribute(name)) a.removeAttribute(name);

  if (changed)
    ('selected' in a ? a.closest('select') : a)?.dispatchEvent(new Event('sigmx-prop-change', { bubbles: true }));
};

const morphChildren = (parent: Node, next: Node, ctx: Ctx): void => {
  let cur: Node | null = parent.firstChild;
  /**
   * Remove old siblings from `cur` up to (not including) `stop`.
   * Kept elements inside removed subtrees stay referenced by `ctx._keep` and are pulled back in later.
   */
  const dropUntil = (stop: Node | null): void => {
    while (cur && cur !== stop) {
      const n = cur;
      cur = cur.nextSibling;
      // A kept element stays connected until it is moved back in, so focus, media and iframe state survive.
      if (ctx._keep.get((n as Element).id) !== n) (n as ChildNode).remove();
    }
  };
  for (const nb of [...next.childNodes]) {
    const kept = ctx._keep.get((nb as Element).id);
    // The kept element itself if it is ahead among the old siblings, otherwise the first one of
    // the same kind (an old element with an id is only reused for the same id).
    let m: Node | null = cur;
    while (
      m &&
      (kept
        ? m !== kept
        : m.nodeName !== nb.nodeName || ((m as Element).id && (m as Element).id !== (nb as Element).id))
    )
      m = m.nextSibling;
    if (m) {
      dropUntil(m);
      cur = m.nextSibling;
      morphNode(m, nb, ctx);
    } else if (kept || (isEl(nb) && idsIn(nb).some((e) => ctx._keep.has(e.id)))) {
      // A kept element elsewhere (moved, or inside a removed subtree) is pulled in here, leaving the
      // remaining old siblings for the next new children. A new element holding kept descendants
      // starts as a shell (same element, attributes, no children) so they can be pulled into it.
      const n = kept || document.importNode(nb, false);
      try {
        (parent as any).moveBefore(n, cur);
      } catch {
        parent.insertBefore(n, cur);
      }
      morphNode(n, nb, ctx);
    } else fresh(nb, (n) => parent.insertBefore(n, cur));
  }
  dropUntil(null);
};

/** Wrap a morph step as an entry point that builds its context: the ids wanted by both trees with the same tag. */
const entry =
  <N>(step: (a: Node, b: Node, ctx: Ctx) => void) =>
  (target: Element, next: N, o: MorphOptions = {}): void => {
    const wanted = new Map(idsIn(next as Element).map((e) => [e.id, e.tagName]));
    step(target, next as Node, {
      _keep: new Map(
        idsIn(target)
          .filter((e) => wanted.get(e.id) === e.tagName)
          .map((e) => [e.id, e]),
      ),
      _ignore: o.ignoreAttr ?? 'data-ignore-morph',
      _preserve: o.preserveAttr ?? 'data-preserve-attr',
    });
  };

export const morph = entry<Element>(morphNode);
export const morphInner = entry<ParentNode>(morphChildren);
