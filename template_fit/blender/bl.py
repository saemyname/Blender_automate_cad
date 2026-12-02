#!/usr/bin/env python3
"""Send Python to the running Blender (blender-mcp add-on, port 9876) and print what it returns.
   usage: bl.py file.py      or      bl.py -c "code"      or      bl.py --info"""
import json, socket, sys
def send(cmd, timeout=600):
    s = socket.create_connection(('localhost', 9876), timeout=timeout); s.sendall(json.dumps(cmd).encode())
    buf = b''
    while True:
        chunk = s.recv(65536)
        if not chunk: break
        buf += chunk
        try: return json.loads(buf.decode())
        except ValueError: continue
    return json.loads(buf.decode())
if sys.argv[1] == '--info': r = send({'type': 'get_scene_info', 'params': {}})
else:
    code = sys.argv[2] if sys.argv[1] == '-c' else open(sys.argv[1]).read()
    r = send({'type': 'execute_code', 'params': {'code': code}})
print(json.dumps(r, indent=1)[:6000])
