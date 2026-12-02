#!/bin/sh
# A drawing in, a frame out.   sh make.sh <drawing.pdf | sheet.svg> <name>
# Writes data/results/<name>.blend, .glb, <name>-final/*.obj and docs/shape-<name>.svg (+ .png), and prints the shape check.
# A PDF is read into a sheet first (data/<name>-sheet.svg); an .svg is taken to be a sheet already.
# Blender runs in the background; nothing needs to be open.
set -e
cd "$(dirname "$0")"
in="$1"; n="$2"; [ -n "$n" ] || { echo "usage: sh make.sh <drawing.pdf | sheet.svg> <name>"; exit 1; }
BLENDER="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
tmp="$(mktemp -d)"; r="data/results"
case "$in" in
  *.pdf) sheet="data/$n-sheet.svg"; pdftocairo -svg "$in" "$tmp/raw.svg"
    # the words on the sheet (macOS text recognition), so named details can be found; without them the sheet is read by shape alone
    pdftoppm -r 330 -png -singlefile "$in" "$tmp/page" && { [ "$(sips -g pixelWidth "$tmp/page.png" | awk '/pixelWidth/{print $2}')" -lt "$(sips -g pixelHeight "$tmp/page.png" | awk '/pixelHeight/{print $2}')" ] && sips -r 90 "$tmp/page.png" > /dev/null; swift tools/ocr.swift "$tmp/page.png" > "$tmp/words.txt" 2> /dev/null; } || : > "$tmp/words.txt"
    node tools/pdfsheet.mjs "$tmp/raw.svg" "$sheet" "$n" "$tmp/words.txt" ;;
  *.svg) sheet="$in" ;;
  *) echo "unknown drawing type: $in"; exit 1 ;;
esac
node tools/fit.mjs data/template/cage.json data/template/sheet.svg "$sheet" "$r/$n.json" $FITFLAGS
rm -rf "$r/$n-final"
HOME=/tmp "$BLENDER" -b --factory-startup --python blender/headless.py -- "$PWD/blender" "$PWD/$r/$n.json" "$PWD/$r/$n.glb" "$PWD/$r/$n-final" "$PWD/$r/$n.blend" > "$tmp/blender.log" 2>&1 || { tail -20 "$tmp/blender.log"; exit 1; }
grep "^CHECK" "$tmp/blender.log" || true
[ -f "$r/$n-final/face_front_outline.json" ] && node tools/frontedge.mjs "$r/$n-final/face_front_outline.json" "$sheet"
echo; node tools/shapecheck.mjs "$r/$n-final" "$sheet" "docs/shape-$n.svg"
qlmanage -t -s 2000 -o docs "docs/shape-$n.svg" > /dev/null 2>&1 && mv "docs/shape-$n.svg.png" "docs/shape-$n.png" || true
echo "built: $r/$n.blend  $r/$n.glb   picture: docs/shape-$n.png"
