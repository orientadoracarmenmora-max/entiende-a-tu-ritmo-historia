#!/bin/zsh
cd -- "${0:A:h}" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
  print -u2 'Para escuchar a Guillermo desde el Mac hace falta Python 3.'
  read -r
  exit 1
fi
exec python3 - <<'PY'
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import webbrowser

with ThreadingHTTPServer(('127.0.0.1', 0), SimpleHTTPRequestHandler) as server:
    address = f'http://127.0.0.1:{server.server_port}/'
    print('Entiende a tu ritmo - Historia: ' + address, flush=True)
    print('Deja esta ventana abierta mientras usas el recurso.', flush=True)
    webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
PY
