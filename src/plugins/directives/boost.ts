import { dom } from '../../lib/dom.js';
import { dir } from '../def.js';

type Place = { pathname: string; search: string };

// A morph may replace the listening element before the new history entry is pushed.
// All boost containers in one runtime must agree on the last visited path.
const current = new WeakMap<object, string>();

/**
 * Turns same-origin links and forms inside the element into requests whose full-document response
 * is morphed into the current page, with history entries: `boost` on a container (or `body`).
 * Needs `httpGet`, `httpPost` and `applyElements`.
 */
export const boost = dir('boost', 10, (ctx) => {
  const { el, runtime, listen, report } = ctx;
  const loc = location;
  const targeted = (target: string | null) => target ?? document.querySelector<HTMLBaseElement>('base[target]')?.target;
  const path = (l: Place = loc) => l.pathname + l.search;
  current.set(runtime, path());
  // Without `evt` (a history traversal) the page is fetched but no entry is pushed.
  const go = (url: { href: string }, evt?: Event, form?: HTMLFormElement, method = 'get') => {
    // A history traversal has already moved the address: remember it before fetching.
    if (evt) evt.preventDefault();
    else current.set(runtime, path());
    Promise.resolve(
      runtime.call(method, { ...ctx, el: form ?? el, evt }, [url.href, { contentType: form && 'form' }]),
    ).then((r) => {
      if (!evt || !r || r.status >= 400) return;
      // The address becomes the final URL: redirects are followed, GET forms carry their fields.
      const next = new URL(r.redirected || (form && method === 'get') ? r.url : url.href);
      current.set(runtime, path(next));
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
        targeted(a.getAttribute('target')) ||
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
    if (e.defaultPrevented || targeted(attr('target')) || method === 'dialog') return;
    // An empty action submits to this page even when relative URLs use a different base.
    let url: URL;
    try {
      url = new URL(attr('action') || loc.href, document.baseURI);
    } catch {
      return;
    }
    if (url.origin !== loc.origin) return;
    // Native GET submissions replace the action query, including a previous search on this page.
    if (method !== 'post') url.search = '';
    go(url, e, form, method === 'post' ? 'post' : 'get');
  });
  // The same path is a hash change: nothing to fetch.
  listen(window, 'popstate', () => path() !== current.get(runtime) && go(loc));
});
