#!/bin/sh
# Packs the Blender add-on: its own file plus blender/cadcage.py (the one place the cage -> objects code lives).
#   sh addon/pack.sh   ->   addon/frame_cage_import.zip
set -e
cd "$(dirname "$0")"
tmp="$(mktemp -d)"; mkdir "$tmp/frame_cage_import"
cp frame_cage_import/__init__.py ../blender/cadcage.py "$tmp/frame_cage_import/"
out="$PWD/frame_cage_import.zip"; [ -f "$out" ] && mv "$out" "$tmp/old.zip"
(cd "$tmp" && zip -q -X -r "$out" frame_cage_import)
echo "packed: addon/frame_cage_import.zip"
