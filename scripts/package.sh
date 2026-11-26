#!/usr/bin/env sh
# Builds ready-to-import wallpaper packages into dist/:
#   dist/fluid-lively.zip           drag into Lively Wallpaper
#   dist/fluid-wallpaper-engine.zip unzip into Wallpaper Engine's projects/myprojects folder
#   dist/fluid-web.zip              the static site, for any web server
set -eu
cd "$(dirname "$0")/.."
command -v zip >/dev/null || { echo "zip is required" >&2; exit 1; }
rm -rf dist && mkdir -p dist/stage
cp -R web dist/stage/fluid
cp LICENSE dist/stage/fluid/LICENSE.txt
(cd dist/stage/fluid && zip -qr ../../fluid-lively.zip .)
(cd dist/stage && zip -qr ../fluid-wallpaper-engine.zip fluid)
(cd dist/stage/fluid && zip -qr ../../fluid-web.zip .)
rm -rf dist/stage
ls -l dist
