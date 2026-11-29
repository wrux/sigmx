// Formatting shared by the Customers partials. It all runs on the server, so every response arrives
// ready to read and the browser formats nothing.
import type { Plan, Status } from '../../../data/customers';

const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const money = (n: number) => eur.format(n);
export const date = (iso: string) => day.format(new Date(`${iso}T00:00:00Z`));
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

const AVATARS = [
  'bg-[#2e2552] text-[#c9b8ff]',
  'bg-[#10322f] text-[#7fe0d0]',
  'bg-[#3a2810] text-[#ffc874]',
  'bg-[#3a1823] text-[#ff9fb6]',
  'bg-[#16283f] text-[#9cc8ff]',
  'bg-accent-low text-accent',
];
export const avatar = (name: string) =>
  AVATARS[[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % AVATARS.length];

export const PLAN_LABEL: Record<Plan, string> = {
  free: 'Free',
  starter: 'Starter',
  pro: 'Pro',
  enterprise: 'Enterprise',
};
export const PLAN_BADGE: Record<Plan, string> = {
  free: 'border-line-strong text-muted',
  starter: 'border-[#28415e] bg-[#9cc8ff]/8 text-[#9cc8ff]',
  pro: 'border-accent/25 bg-accent-low text-accent',
  enterprise: 'border-[#4a3c8f] bg-[#7c5cff]/14 text-[#c9b8ff]',
};
export const STATUS_LABEL: Record<Status, string> = { active: 'Active', trial: 'Trial', churned: 'Churned' };
export const STATUS_DOT: Record<Status, string> = { active: 'bg-good', trial: 'bg-warm', churned: 'bg-bad' };

/** A string as a JavaScript literal for an expression inside an attribute. */
export const js = (s: string) => JSON.stringify(s);
