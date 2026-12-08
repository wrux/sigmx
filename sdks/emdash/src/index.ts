import sigmxAstro, { type SigmxIntegrationOptions } from '@sigmx/astro';
import type { AstroIntegration } from 'astro';

export { bootScript, type PrecompileOptions } from '@sigmx/astro';

export interface SigmxEmDashOptions extends SigmxIntegrationOptions {
  /**
   * Path prefixes where the client must not boot. Default `['/_emdash/']`, which keeps sigmx out of
   * EmDash's React admin (its markup is not written for sigmx, and the admin does not need it).
   * Pass `[]` to boot on every page, as `@sigmx/astro` does.
   */
  exclude?: string[];
}

/**
 * The descriptor of the `sigmx-live` native plugin, for `emdash({ plugins: [sigmxLive()] })`. It
 * turns EmDash's content hooks into notices that `liveContent()` from `@sigmx/emdash/live` streams
 * to open pages. Its runtime lives in `@sigmx/emdash/live`, which EmDash loads on its own.
 */
export const sigmxLive = () => ({
  id: 'sigmx-live',
  version: '0.3.0',
  format: 'native' as const,
  entrypoint: '@sigmx/emdash/live',
  options: {},
});

const BOOT = 'virtual:sigmx-emdash-boot';
const RESOLVED = `\0${BOOT}`;

/**
 * The script injected on every page when `exclude` is set: it imports the boot module only off the
 * excluded paths. The boot module is the same one `@sigmx/astro` would have injected directly.
 */
export const guardScript = (exclude: string[]): string =>
  `if (!${JSON.stringify(exclude)}.some((p) => location.pathname.startsWith(p))) import(${JSON.stringify(BOOT)});\n`;

/**
 * sigmx for an EmDash site. Add it to `integrations` next to `emdash()`. It is `@sigmx/astro` (auto
 * mode, presets, precompiled expressions) with one difference: the client stays off the admin.
 *
 * ```js
 * integrations: [react(), emdash({ … }), sigmx({ plugins: 'auto' })]
 * ```
 */
export default function sigmx(options: SigmxEmDashOptions = {}): AstroIntegration {
  const { exclude = ['/_emdash/'], ...astroOptions } = options;
  const inner = sigmxAstro(astroOptions);
  const setup = inner.hooks['astro:config:setup'];
  return {
    name: '@sigmx/emdash',
    hooks: {
      ...inner.hooks,
      'astro:config:setup': (params) => {
        let boot: string | undefined;
        setup?.({
          ...params,
          injectScript: (stage, src) => {
            if (stage === 'page' && exclude.length) boot = src;
            else params.injectScript(stage, src);
          },
        });
        if (boot === undefined) return;
        const code = boot;
        params.updateConfig({
          vite: {
            plugins: [
              {
                name: 'sigmx-emdash-boot',
                resolveId: (id: string) => (id === BOOT ? RESOLVED : undefined),
                load: (id: string) => (id === RESOLVED ? code : undefined),
              },
            ],
          },
        });
        params.injectScript('page', guardScript(exclude));
      },
    },
  };
}
