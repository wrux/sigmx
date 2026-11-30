#!/usr/bin/env sh
# Build the plugin, start DDEV, install WordPress with demo content. Safe to run again.
set -eu
cd "$(dirname "$0")"
../../sdks/wordpress/sigmx/bin/build.sh
ddev start
ddev wp core is-installed 2>/dev/null || {
  ddev wp core download --path=web --skip-content --force
  ddev wp core install --url="$(ddev describe -j | sed -n 's/.*"primary_url": *"\([^"]*\)".*/\1/p' | head -1)" \
    --title="sigmx on WordPress" --admin_user=admin --admin_password=admin --admin_email=admin@example.test --skip-email
  ddev wp theme install twentytwentyfive --activate
  ddev wp rewrite structure '/%postname%/'
  for t in "Descaling a kettle" "Choosing a teapot" "Cold brew in a hurry" "Why loose leaf" "The perfect toast" "Milk first?"; do
    ddev wp post create --post_status=publish --post_title="$t" --post_content="<!-- wp:paragraph --><p>Notes on $t. $(printf 'Tea and toast and more tea. %.0s' 1 2 3 4 5 6)</p><!-- /wp:paragraph -->" >/dev/null
  done
  ddev wp post create --post_type=page --post_status=publish --post_title="sigmx demo" --post_name=demo \
    --post_content='<!-- wp:shortcode -->[sigmx_demo]<!-- /wp:shortcode -->' >/dev/null
}
ddev wp plugin activate sigmx sigmx-demo
echo "Open $(ddev describe -j | sed -n 's/.*"primary_url": *"\([^"]*\)".*/\1/p' | head -1)/demo/ (admin / admin)"
