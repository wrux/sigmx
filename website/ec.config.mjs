import { pluginLineNumbers } from '@expressive-code/plugin-line-numbers';
import { defineEcConfig } from 'astro-expressive-code';

// Code blocks site-wide, and the <Code> component (the example workbench uses it with line numbers).
export default defineEcConfig({
  themes: ['github-dark-default'],
  plugins: [pluginLineNumbers()],
  // Line numbers only where asked for (the example workbench), not on every snippet.
  defaultProps: { showLineNumbers: false },
  useDarkModeMediaQuery: false,
  styleOverrides: {
    borderRadius: '0.6rem',
    borderColor: 'var(--color-line)',
    codeFontFamily: 'var(--font-mono)',
    codeFontSize: '0.84rem',
    codeBackground: 'var(--color-panel)',
    uiFontFamily: 'var(--font-sans)',
    frames: {
      editorTabBarBackground: 'var(--color-panel)',
      editorActiveTabBackground: 'var(--color-raised)',
      editorActiveTabIndicatorTopColor: 'var(--color-accent)',
      terminalTitlebarBackground: 'var(--color-panel)',
      terminalBackground: 'var(--color-panel)',
      frameBoxShadowCssValue: 'none',
    },
  },
});
