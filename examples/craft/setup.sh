#!/usr/bin/env sh
# Create a Craft 6 beta project in ./app with DDEV, install the sigmx plugin from this repo, and wire in the demo.
# Safe to run again.
set -eu
cd "$(dirname "$0")"
here="$(pwd)"
../../sdks/craft/bin/build.sh

mkdir -p app && cd app
if [ ! -f .ddev/config.yaml ]; then
  # Plain bind mounts rather than Mutagen, so the Composer path repositories can symlink to /var/www/sdks.
  ddev config --project-name=sigmx-craft --project-type=laravel --docroot=public --php-version=8.5 --database=mysql:8.4 --performance-mode=none
fi
# The plugin, the PHP core and the demo routes come straight from the repo, so edits show up without copying.
cat > .ddev/docker-compose.sigmx.yaml <<'YAML'
services:
  web:
    volumes:
      - ../../../../sdks:/var/www/sdks
      - ../../site:/var/www/site
YAML
ddev start

if [ ! -f artisan ]; then
  ddev composer create-project "craftcms/craft:^6.0.0-beta.1" --no-scripts --no-interaction
  ddev exec 'cp -n .env.example .env; php artisan key:generate --ansi'
  ddev exec 'rm composer.json && mv composer.json.default composer.json'
fi

ddev composer config repositories.sigmx-php '{"type": "path", "url": "/var/www/sdks/php", "options": {"symlink": true}}'
ddev composer config repositories.sigmx-craft '{"type": "path", "url": "/var/www/sdks/craft", "options": {"symlink": true}}'
ddev composer config minimum-stability dev
ddev composer require "sigmx/sigmx:@dev" "sigmx/craft:@dev" --no-interaction

ddev artisan craft:install:check >/dev/null 2>&1 || ddev artisan craft:install --no-interaction \
  --username=admin --password=password --email=admin@example.test \
  --siteName="sigmx on Craft" --siteUrl='$DDEV_PRIMARY_URL' --language=en-GB --timezone=UTC
ddev artisan craft:plugin:install sigmx --no-interaction || true
ddev artisan vendor:publish --tag=sigmx --force

# Templates are copied rather than mounted: create-project needs an empty folder. Rerun to pick up edits.
cp -R ../site/views/. resources/views/

grep -q "/var/www/site/routes.php" routes/web.php || printf "\nrequire '/var/www/site/routes.php';\n" >> routes/web.php

echo "Open $(ddev describe -j | sed -n 's/.*"primary_url": *"\([^"]*\)".*/\1/p' | head -1)/demo (control panel: admin / password)"
