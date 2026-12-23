#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
root=luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan
(cd "$root/vendor"; sha256sum -c -) <ci/pdfjs.sha256
for f in "$root"/*.js; do node --check "$f"; done
node -e "new Function(require('fs').readFileSync(process.argv[1], 'utf8'))" "$root/../view/tpac/floorplan.js"
if [ "${BROWSER_TESTS:-0}" = 1 ]; then node tests/prototype.cjs; node tests/browser.cjs; fi
node --test tests/*.test.js
mkdir -p artifacts
rm -f artifacts/*.ipk
python3 -B ci/package.py
(cd artifacts && sha256sum -c SHA256SUMS)
