#!/bin/sh
# cage.sh "<python expression using cadcage as cc>"
DIR="$(cd "$(dirname "$0")" && pwd)"
python3 "$DIR/bl.py" -c "import sys, importlib
sys.path.insert(0, r'$DIR') if r'$DIR' not in sys.path else None
import cadcage as cc; importlib.reload(cc)
print($1)"
