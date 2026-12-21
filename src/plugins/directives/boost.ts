import { dom } from '../../lib/dom.js';
import { dir } from '../def.js';

type Place = { pathname: string; search: string };

/**
 * Turns same-origin links and forms inside the element into requests whose full-document response
 * is morphed into the current page, with history entries: `boost` on a container (or `body`).
 * Needs `httpGet`, `httpPost` and `applyElements`.
 */
export const boost = dir('boost', 10, (ctx) => {
  const { el, runtime, listen, report } = ctx;
  const loc = location;
  const path = (l: Place = loc) => l.pathname + l.search;
  let current = path();
  // Without `evt` (a history traversal) the page is fetched but no entry is pushed.
  const go = (url: { href: string }, evt?: Event, form?: HTMLFormElement, method = 'get') => {
    // A history traversal has already moved the address: remember it before fetching.
    if (evt) evt.preventDefault();
    else current = path();
    Promise.resolve(
      runtime.call(method, { ...ctx, el: form ?? el, evt }, [url.href, { contentType: form && 'form' }]),
    ).then((r) => {
      if (!evt || !r || r.status >= 400) return;
      // The address becomes the final URL: redirects are followed, GET forms carry their fields.
      const next = new URL(r.redirected || (form && method === 'get') ? r.url : url.href);
      current = path(next);
      history.pushState(null, '', next.href);
      // Fragments are percent-encoded IDs, including Unicode and CSS punctuation.
      let target: HTMLElement | null = null;
      try {
        if (next.hash) target = document.getElementById(decodeURIComponent(next.hash.slice(1)));
      } catch {
        // A malformed escape has no target.
      }
      target ? target.scrollIntoView() : scrollTo(0, 0);
    }, report);
  };
  listen(el, 'click', (e: MouseEvent) => {
    const a = dom(e.target as Element, 'closest', 'a[href]') as HTMLAnchorElement | null;
    if (
      a &&
      !(
        e.defaultPrevented ||
        e.button ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        a.target ||
        a.hasAttribute('download')
      ) &&
      a.origin === loc.origin &&
      !(a.hash && path(a) === path())
    )
      go(a, e);
  });
  listen(el, 'submit', (e: SubmitEvent) => {
    const form = e.target as HTMLFormElement;
    // Attributes, not properties: an <input name="action"> shadows form.action; the submitter may override.
    const attr = (name: string) => e.submitter?.getAttribute(`form${name}`) ?? dom(form, 'getAttribute', name);
    const method = `${attr('method')}`.toLowerCase(); // 'null' when absent: a GET
    const url = new URL(attr('action') || loc.href, loc.href);
    if (!e.defaultPrevented && !attr('target') && method !== 'dialog' && url.origin === loc.origin)
      go(url, e, form, method === 'post' ? 'post' : 'get');
  });
  // The same path is a hash change: nothing to fetch.
  listen(window, 'popstate', () => path() !== current && go(loc));
});
