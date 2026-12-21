// The page's styles, compiled in the browser by Tailwind's browser build (see Layout in components.tsx).
// A string rather than a file so the server code runs unchanged on Node, Bun, Deno or Workers.
export const styles = `
/* The sigmx brand, as on sigmx.dev: dark only, one lime accent, Satoshi and IBM Plex Mono. */
@theme {
  --font-sans: "Satoshi", system-ui, sans-serif;
  --font-mono: "IBM Plex Mono", ui-monospace, monospace;
  --color-bg: #0b0d0d;
  --color-panel: #101311;
  --color-raised: #181c1a;
  --color-line: #2a2e2a;
  --color-line-strong: #363b37;
  --color-faint: #5a605a;
  --color-muted: #8e938a;
  --color-soft: #c4c7bd;
  --color-ink: #e8e9df;
  --color-bright: #f6f5eb;
  --color-accent: #d7ff00;
  --color-accent-high: #e6ff70;
  --color-accent-low: #292f0b;
  --color-on-accent: #11140b;
  --color-bad: #e5484d;
  --shadow-card: 0 1px 2px rgb(0 0 0 / 0.4), 0 12px 32px -12px rgb(0 0 0 / 0.6);
}

@layer base {
  :root {
    color-scheme: dark;
  }
  body {
    @apply min-h-screen bg-bg font-sans text-ink antialiased;
    background-image:
      linear-gradient(rgb(246 245 235 / 0.025) 1px, transparent 1px),
      linear-gradient(90deg, rgb(246 245 235 / 0.025) 1px, transparent 1px);
    background-size: 64px 64px;
  }
  ::selection {
    @apply bg-accent text-on-accent;
  }
  :focus-visible {
    @apply outline-2 outline-offset-2 outline-accent;
  }
  code {
    @apply rounded-[5px] bg-raised px-1.5 py-0.5 font-mono text-[0.85em] text-soft;
  }
  [data-cloak] {
    display: none !important;
  }
}

/* A few short class names keep the markup about the data-* attributes rather than the styling. */
@layer components {
  main {
    @apply wrap-anywhere;
  }
  .card {
    @apply grid grid-cols-1 gap-4 rounded-[14px] border border-line bg-panel p-[min(1.5rem,5vw)] shadow-card;
  }
  .card-head {
    @apply flex flex-wrap items-center justify-between gap-x-3 gap-y-1;
  }
  .card-head h2 {
    @apply text-base font-bold text-bright;
  }
  .tag {
    @apply rounded-md border border-line px-1.5 py-0.5 font-mono text-[0.7rem] text-muted;
  }
  .row {
    @apply flex flex-wrap items-center gap-[min(0.75rem,3vw)];
  }
  .btn {
    @apply inline-flex max-w-full shrink-0 cursor-pointer items-center justify-center rounded-lg bg-accent px-4 py-2 font-bold text-on-accent transition hover:enabled:-translate-y-px hover:enabled:shadow-[0_6px_16px_-8px_var(--color-accent)] aria-disabled:pointer-events-none aria-disabled:opacity-60;
  }
  .btn-round {
    @apply inline-flex size-[max(40px,1.5em)] shrink-0 cursor-pointer items-center justify-center rounded-full border border-line text-lg text-bright transition hover:border-line-strong hover:bg-raised;
  }
  .field {
    @apply w-full min-w-0 flex-[1_1_10rem] rounded-[10px] border border-line bg-bg px-3 py-2.5 text-ink transition placeholder:text-muted focus:border-accent focus:shadow-[0_0_0_3px_var(--color-accent-low)] focus:outline-none;
  }
  .hint {
    @apply text-sm text-muted;
  }
  .ok {
    @apply text-sm text-accent-high;
  }
  .bad {
    @apply text-sm text-bad;
  }
  .busy {
    @apply shrink-0 font-mono text-xs text-muted;
  }
  .chip {
    @apply rounded-full bg-accent-low px-2.5 py-0.5 text-[0.72rem] font-semibold tracking-wide text-accent uppercase;
  }
  .list {
    @apply divide-y divide-line overflow-hidden rounded-[10px] border border-line bg-bg transition-opacity duration-200;
  }
  .list li {
    @apply px-3 py-2;
  }
  .track {
    @apply h-2 overflow-hidden rounded-full bg-raised;
  }
  .fill {
    @apply h-full bg-accent transition-[width];
  }
}
`;
