// The site's top-level sections. Each owns one directory under src/content/docs (its id), which is
// also its URL prefix, and gets its own sidebar. Inside a section, groups map to subdirectories; a
// group with `categories` is split by the `category` frontmatter of its pages, in this order.

export interface Group {
  /** Sidebar heading. Empty for the section's own overview link, which sits above the groups. */
  label: string;
  /** Directory under src/content/docs, without slashes at either end. */
  dir: string;
  /** Split the group into these categories (pages carry `category` in their frontmatter). */
  categories?: string[];
  /** Show page labels in the monospace face: for API names such as `show` or `@peek`. */
  mono?: boolean;
  /** One line for the group's card on the section overview. */
  blurb?: string;
}

export interface Section {
  id: string;
  label: string;
  /** One line for the header tooltip and the top of the sidebar. */
  blurb: string;
  groups: Group[];
}

export const sections: Section[] = [
  {
    id: 'docs',
    label: 'Docs',
    blurb: 'Install it, learn the model, ship it.',
    groups: [
      { label: '', dir: 'docs' },
      { label: 'Getting started', dir: 'docs/start', blurb: 'What sigmx is, how to install it, and a first page.' },
      {
        label: 'Core concepts',
        dir: 'docs/concepts',
        blurb: 'Attributes, expressions, signals, forms, the server and the morph.',
      },
      { label: 'Guides', dir: 'docs/guides', blurb: 'Errors, testing, and moving over from other libraries.' },
      { label: 'Build tooling', dir: 'docs/tooling', blurb: 'Auto mode, precompiled expressions, the CLI and Vite.' },
      { label: 'Server SDKs', dir: 'docs/sdks', blurb: 'Send patches from Astro, EmDash, Hono or Rust.' },
      {
        label: 'API reference',
        dir: 'docs/api',
        mono: true,
        blurb: 'The JavaScript API: createSigmx, the store, events.',
      },
      { label: 'Project', dir: 'docs/project', blurb: 'How it is built, and what stays stable.' },
    ],
  },
  {
    id: 'plugins',
    label: 'Plugins',
    blurb: 'Every built-in directive and function, and how to write your own.',
    groups: [
      { label: '', dir: 'plugins' },
      {
        label: 'Directives',
        dir: 'plugins/directives',
        mono: true,
        blurb: 'data-* attributes that bind the page to signals and the server.',
        categories: ['State', 'Rendering', 'Events', 'Forms', 'Navigation and storage', 'Motion', 'DOM'],
      },
      {
        label: 'Functions',
        dir: 'plugins/functions',
        mono: true,
        blurb: '@-functions callable from any expression.',
        categories: ['Requests', 'Signals', 'Browser', 'Formatting'],
      },
      {
        label: 'Writing plugins',
        dir: 'plugins/writing',
        blurb: 'Directives, functions and server-event handlers of your own.',
      },
    ],
  },
  {
    id: 'registry',
    label: 'Registry',
    blurb: 'Plugins you copy into your project with npx sigmx add.',
    groups: [
      { label: '', dir: 'registry' },
      {
        label: 'Catalog',
        dir: 'registry',
        categories: ['Overlays', 'Navigation', 'Accessibility', 'Server events', 'Analytics'],
      },
    ],
  },
  {
    id: 'ui',
    label: 'UI',
    blurb: 'Interface components built from HTML, CSS and sigmx attributes.',
    groups: [
      { label: '', dir: 'ui' },
      {
        label: 'Components',
        dir: 'ui',
        categories: ['Overlays', 'Forms', 'Navigation', 'Feedback'],
      },
    ],
  },
  {
    id: 'examples',
    label: 'Examples',
    blurb: 'Complete apps, server and all.',
    groups: [
      { label: '', dir: 'examples' },
      { label: 'Apps', dir: 'examples' },
    ],
  },
];
