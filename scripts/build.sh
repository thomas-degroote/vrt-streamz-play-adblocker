#!/bin/sh
# Maakt dist/<naam>-<versie>.zip om op te laden in de Chrome Web Store.
# Alleen wat de extensie nodig heeft gaat mee (geen README, store/, scripts/...).
# Gebruik: sh scripts/build.sh
set -eu
cd "$(dirname "$0")/.."

FILES="manifest.json src rules icons"

# Controles: geldige JSON en JavaScript.
for f in manifest.json rules/*.json; do
  python3 -m json.tool "$f" >/dev/null || { echo "Ongeldige JSON: $f" >&2; exit 1; }
done
if command -v node >/dev/null 2>&1; then
  for f in $(find src -name '*.js'); do
    node --check "$f" || { echo "Syntaxfout: $f" >&2; exit 1; }
  done
fi

VERSION=$(python3 -c 'import json; print(json.load(open("manifest.json"))["version"])')
OUT="dist/vrt-streamz-play-adblocker-$VERSION.zip"
mkdir -p dist
rm -f "$OUT"
zip -qrX "$OUT" $FILES -x '*.DS_Store'
echo "Klaar: $OUT"
unzip -l "$OUT"
