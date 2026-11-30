#!/usr/bin/env sh
# Copy the browser client into the plugin. Run after `npm run build` at the repo root.
set -eu
here="$(cd "$(dirname "$0")/.." && pwd)"
cp "$here/../../dist/sigmx.standalone.js" "$here/resources/js/sigmx.js"
echo "sigmx client copied to $here/resources/js/sigmx.js"
