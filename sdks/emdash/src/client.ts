// For a theme that sets `inject: false` and loads the client itself: `<script>import '@sigmx/emdash/client'</script>`
// boots nothing; it re-exports the runtime so a custom entrypoint can build its own instance.
export * from '@sigmx/astro/client';
