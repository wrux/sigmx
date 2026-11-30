# sigmx on Craft CMS 6

A Craft 6 beta site in DDEV running the [sigmx plugin](../../sdks/craft). `setup.sh` creates the Craft project in `app/` (ignored by git), installs the plugin and the PHP core from this repo through Composer path repositories, and wires in the demo from [site/](site): routes are mounted, templates are copied, so rerun `setup.sh` after editing them.

- **Live search** and **notes**: Twig-only endpoints in [site/views/_sigmx](site/views/_sigmx), reached at `/sigmx/<name>`.
- **Kudos** (JSON) and **brew** (a streamed job): Laravel routes in [site/routes.php](site/routes.php).

```bash
npm run build          # at the repo root, once
./setup.sh
```

Then open `https://sigmx-craft.ddev.site/demo` (control panel: admin / password). Craft 6 needs PHP 8.5, so you need DDEV 1.25 or later.
