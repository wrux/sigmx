# sigmx on WordPress

A WordPress site in DDEV running the [sigmx plugin](../../sdks/wordpress) with a demo plugin, [sigmx-demo](sigmx-demo/sigmx-demo.php). Its routes, hooks and shortcode are wired up with attributes. The demo page has:

- **Live search** over posts: `GET`, answered with HTML morphed in by id.
- **Kudos**: `POST`, answered with JSON merged into the signals. Logged-in editors also get a Reset button, a `DELETE` route behind `capability: 'edit_posts'`.
- **A streamed job** that counts the words in every post, streaming progress and a log line per post. It resumes from `Last-Event-ID` if the stream drops.

```bash
npm run build          # at the repo root, once, for dist/sigmx.standalone.js
./setup.sh
```

Then open `https://sigmx-wordpress.ddev.site/demo/` (admin / admin). The plugin and the demo are mounted from the repo, so edits show up on reload. Rerun `../../sdks/wordpress/sigmx/bin/build.sh` after changing the PHP core or the client.
