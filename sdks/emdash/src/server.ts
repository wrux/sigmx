// Helpers for Astro endpoints in an EmDash site (`src/pages/**/*.ts`). These run in the site
// process with a real Request and Response, so everything sigmx can send works here, long-lived
// event streams included. Plugin routes cannot stream; use `@sigmx/emdash/plugin` there.
export * from 'sigmx/server';
