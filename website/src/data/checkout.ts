// The shop behind the checkout example. The page renders the basket from it, and the endpoint
// prices the order from it again, so the browser's total is never trusted.
export const products = [
  {
    key: 'kettle',
    name: 'Stovetop kettle',
    note: 'Enamel, 1.2 litres',
    price: 34.5,
    emoji: '🫖',
    tint: 'bg-[#2b2417]',
  },
  {
    key: 'teapot',
    name: 'Ceramic teapot',
    note: 'Hand glazed, serves four',
    price: 22,
    emoji: '🍵',
    tint: 'bg-[#16291d]',
  },
  { key: 'cups', name: 'Cups, set of four', note: 'Stoneware, 250 ml', price: 18, emoji: '☕', tint: 'bg-[#2a1b17]' },
  {
    key: 'tea',
    name: 'Loose-leaf sampler',
    note: 'Six teas, 50 g each',
    price: 12.5,
    emoji: '🌿',
    tint: 'bg-[#1d2a12]',
  },
] as const;

export const shipping = {
  standard: { label: 'Standard', note: '3–5 working days', price: 4.9, freeOver: 50, days: 5 },
  express: { label: 'Express', note: 'Next working day', price: 9.9, freeOver: Infinity, days: 1 },
} as const;

export const countries = { GB: 'United Kingdom', NL: 'Netherlands', DE: 'Germany', US: 'United States' } as const;

/** Promotion codes and the share of the item total they take off. */
export const promos: Record<string, number> = { SIGMX10: 0.1, TEATIME: 0.15 };

export const MAX_QTY = 10;

export type Qty = Partial<Record<(typeof products)[number]['key'], number>>;

/** Prices an order. Used by the endpoint for the receipt; the page computes the same numbers from signals. */
export const price = (qty: Qty, method: string, promo: string) => {
  const items = products.reduce((s, p) => s + (Number(qty[p.key]) || 0) * p.price, 0);
  const discount = Math.round(items * (promos[promo.trim().toUpperCase()] ?? 0) * 100) / 100;
  const ship = shipping[method as keyof typeof shipping] ?? shipping.standard;
  const delivery = items - discount >= ship.freeOver ? 0 : ship.price;
  return { items, discount, delivery, total: Math.round((items - discount + delivery) * 100) / 100 };
};
