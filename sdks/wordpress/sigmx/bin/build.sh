#!/usr/bin/env sh
# Copy the PHP core and the browser client into the plugin. Run from anywhere after `npm run build` at the repo root.
set -eu
here="$(cd "$(dirname "$0")/.." && pwd)"
root="$(cd "$here/../../.." && pwd)"
rm -rf "${here:?}/lib" "${here:?}/assets"
mkdir -p "$here/lib" "$here/assets"
cp "$root"/sdks/php/src/*.php "$here/lib/"
cp "$root/dist/sigmx.standalone.js" "$here/assets/sigmx.js"
echo "sigmx plugin built in $here"
