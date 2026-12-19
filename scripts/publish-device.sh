#!/usr/bin/env bash
# Builds the on-device edition and copies it into a checkout of the GitHub Pages site, ready to
# commit and push. Keeps the previous release's code files next to the new ones, so a window
# that was open during the update still finds the pages it hasn't loaded yet.
#
#   scripts/publish-device.sh <path-to-site-checkout>
#
# The site checkout is the branch GitHub Pages serves (here: gh-pages, mirrored on main).
set -euo pipefail

site="${1:?usage: scripts/publish-device.sh <path-to-site-checkout>}"
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/apps/web/dist-device"

[ -d "$site/.git" ] || { echo "$site is not a git checkout" >&2; exit 1; }

npm run build:device -w @sls/web

# Code files of the release being replaced (not precached by the new service worker).
previous="$(mktemp -d)"
trap 'rm -rf "$previous"' EXIT
# Only that release's own files (its service worker lists them), so old files don't pile up.
mkdir -p "$previous/assets"
if [ -f "$site/sw.js" ]; then
  grep -o '"\./assets/[^"]*"' "$site/sw.js" | tr -d '"' | sed 's#^\./assets/##' | while read -r name; do
    [ -f "$site/assets/$name" ] && cp "$site/assets/$name" "$previous/assets/$name"
  done
fi

# Replace everything except the repository itself and its README.
find "$site" -mindepth 1 -maxdepth 1 ! -name .git ! -name README.md ! -name .nojekyll -exec rm -rf {} +
cp -R "$out/." "$site/"
touch "$site/.nojekyll"

kept=0
for f in "$previous"/assets/*; do
  [ -f "$f" ] || continue
  name="$(basename "$f")"
  if [ ! -e "$site/assets/$name" ]; then
    cp "$f" "$site/assets/$name"
    kept=$((kept + 1))
  fi
done

echo "Site updated in $site ($(find "$out" -type f | wc -l) files, $kept kept from the previous release)."
echo "Next: cd $site && git add -A && git commit -m 'Update the app' && git push"
