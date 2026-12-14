#!/bin/sh
# Give every local script and stylesheet link in the HTML pages a fresh version
# stamp (?v=YYYYMMDDHHMMSS). Browsers cache files by URL, so after a push to
# GitHub Pages a new page always loads the scripts that belong to it, never an
# older cached copy. Run by the pre-commit hook (.githooks/pre-commit); safe to
# run by hand. Usage: tools/stamp-version.sh [stamp]
set -e
cd "$(dirname "$0")/.."
stamp="${1:-$(date -u +%Y%m%d%H%M%S)}"
for f in index.html tests/index.html cross-stitch/index.html; do
  # src="js/app.js" or src="js/app.js?v=…" → src="js/app.js?v=<stamp>"; URLs with ":" are left alone.
  perl -pi -e 's{\b(src|href)="([^":?]+\.(?:js|css))(?:\?v=\d+)?"}{$1="$2?v='"$stamp"'"}g' "$f"
done
echo "Stamped asset links with v=$stamp"
