#!/bin/sh
# fit.sh <template cage.json> <template sheet> <target sheet> <name> [--plate <plate.json> <plate.obj> <crease>] [--spine]
# Fits, builds in the open Blender and exports, into data/results/<name>-fit*. With --plate it then checks how far back the
# built end pieces reach against the drawing and runs once more with the shortfall added.
cd "$(dirname "$0")/.."; R="$PWD"
N="$4"; A="$1"; B="$2"; C="$3"; shift 4
pass() {
  node tools/fit.mjs "$A" "$B" "$C" "$R/data/results/$N-fit.json" "$@" || exit 1
  sh blender/cage.sh "cc.build(r'$R/data/results/$N-fit.json')['total']" | grep -E '"(result|message)": "'
  sh blender/cage.sh "cc.export(r'$R/data/results/$N-fit.glb', r'$R/data/results/$N-fit-final')['bytes']" | grep -E '"message"'
}
pass "$@"
case "$*" in *--plate*)
  S=$(node tools/reach.mjs "$C" "$R/data/results/$N-fit-final/face_front.obj"); echo "end piece stops $S mm short of the drawing: refitting"
  pass "$@" --raise "$S" > /dev/null
  echo "after refit: $(node tools/reach.mjs "$C" "$R/data/results/$N-fit-final/face_front.obj") mm short";;
esac
exit 0
