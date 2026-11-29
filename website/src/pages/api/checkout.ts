import { json, readSignals, sseStream } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import Receipt from '../../components/examples/checkout/Receipt.astro';
import { countries, MAX_QTY, price, products, promos } from '../../data/checkout';

export const prerender = false;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Errors = Record<string, string>;

const POSTCODE: Record<string, RegExp> = {
  GB: /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/i,
  NL: /^\d{4} ?[A-Z]{2}$/i,
  DE: /^\d{5}$/,
  US: /^\d{5}(-\d{4})?$/,
};
/** The checksum every real card number passes. */
const luhn = (digits: string) =>
  [...digits].reverse().reduce((sum, d, i) => {
    const n = Number(d) * (i % 2 ? 2 : 1);
    return sum + (n > 9 ? n - 9 : n);
  }, 0) %
    10 ===
  0;
const expired = (exp: string) => {
  const [mm, yy] = exp.split('/').map(Number);
  const now = new Date();
  return yy + 2000 < now.getFullYear() || (yy + 2000 === now.getFullYear() && mm < now.getMonth() + 1);
};

// One function per step. Every field of the step gets a key, '' when it is fine, so the reply also
// clears a message the user has since fixed.
const steps: Record<number, (o: any) => Errors> = {
  1: (o) => {
    const qty = Object.values(o.qty ?? {}).map(Number);
    return {
      qty: !qty.some((n) => n > 0)
        ? 'Your basket is empty. Add at least one item.'
        : qty.some((n) => n > MAX_QTY)
          ? `There is a limit of ${MAX_QTY} of each item.`
          : '',
    };
  },
  2: (o) => {
    const s = (k: string) => String(o[k] ?? '').trim();
    return {
      name: s('name').length < 2 ? 'Who is it for? Enter a full name.' : '',
      email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s('email')) ? '' : 'That email address does not look right.',
      street: s('street').length < 5 ? 'Enter a street and house number.' : '',
      city: s('city').length < 2 ? 'Enter a town or city.' : '',
      country: s('country') in countries ? '' : 'We do not deliver there yet.',
      postcode:
        POSTCODE[s('country')]?.test(s('postcode')) === false
          ? `That is not a valid postcode for ${countries[s('country') as keyof typeof countries]}.`
          : '',
    };
  },
  3: (o) => {
    const card = String(o.card ?? '').replace(/\s/g, '');
    const exp = String(o.exp ?? '');
    return {
      holder: String(o.holder ?? '').trim().length < 2 ? 'Enter the name shown on the card.' : '',
      card: !/^\d{16}$/.test(card)
        ? 'A card number has 16 digits.'
        : !luhn(card)
          ? 'That number fails the card checksum. Try 4242 4242 4242 4242.'
          : '',
      exp: !/^(0[1-9]|1[0-2])\/\d{2}$/.test(exp) ? 'Use MM/YY.' : expired(exp) ? 'This card has expired.' : '',
      cvc: /^\d{3}$/.test(String(o.cvc ?? '')) ? '' : 'Three digits, on the back of the card.',
    };
  },
};
const failed = (e: Errors) => Object.values(e).some(Boolean);

export const POST: APIRoute = async ({ request, url }) => {
  const { step = 1, order = {} } = await readSignals(request);
  await sleep(350); // a real payment provider takes a moment

  // The promotion code field has its own button and its own reply.
  if (url.searchParams.get('action') === 'promo') {
    const code = String(order.promo ?? '')
      .trim()
      .toUpperCase();
    const off = promos[code];
    return off
      ? json({ discount: off, errors: { promo: '' }, promoNote: `${code}: ${off * 100}% off the items` })
      : json({
          discount: 0,
          errors: { promo: code ? `${code} is not a valid code.` : 'Enter a code first.' },
          promoNote: '',
        });
  }

  // Validate every step up to the current one, so a URL edited to ?step=3 cannot skip the address.
  const current = Math.min(3, Math.max(1, Number(step)));
  for (let n = 1; n <= current; n++) {
    const errors = steps[n](order);
    if (failed(errors)) return json({ errors, step: n });
  }
  if (current < 3) return json({ errors: steps[current](order), step: current + 1 });

  // Paid: render the confirmation from the server's own prices, then forget the card details.
  const totals = price(order.qty ?? {}, order.shipping, order.promo ?? '');
  const lines = products
    .filter((p) => Number(order.qty?.[p.key]) > 0)
    .map((p) => ({ ...p, qty: Number(order.qty[p.key]) }));
  const number = `SGX-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const receipt = await (await AstroContainer.create()).renderToString(Receipt, {
    props: { number, order, lines, totals, last4: String(order.card).replace(/\s/g, '').slice(-4) },
  });
  return sseStream((s) => {
    s.patchElements(receipt);
    s.patchSignals({ step: 4, order: { card: '', exp: '', cvc: '' } }); // never keep the card number around
  });
};
