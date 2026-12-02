#!/bin/sh
# close.sh <rotX> <rotZ> "(x,y,z)" <distance> <True|False wire> <out.png>
cd "$(dirname "$0")"; python3 - "$@" <<'PY'
import json, socket, sys
def send(cmd):
    s = socket.create_connection(('localhost', 9876), timeout=60); s.sendall(json.dumps(cmd).encode()); buf = b''
    while True:
        c = s.recv(65536)
        if not c: break
        buf += c
        try: return json.loads(buf.decode())
        except ValueError: pass
send({'type': 'execute_code', 'params': {'code': f"ROTX={sys.argv[1]}; ROTZ={sys.argv[2]}; AT={sys.argv[3]}; DIST={sys.argv[4]}; WIRE={sys.argv[5]}\n" + open('close.py').read()}})
send({'type': 'get_viewport_screenshot', 'params': {'max_size': 1400, 'filepath': sys.argv[6], 'format': 'png'}})
PY
