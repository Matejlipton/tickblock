"""Serve src/ for browser previews with caching turned off.

    python scripts/preview.py [port]      (default 5174)

/demo loads made-up demo trackers (scripts/demo-data.js, needs Node) into the
preview's localStorage and opens the app: for README screenshots. The data you
had in the preview is kept under `tickblock-preview-v2-before-demo`.

`python -m http.server` lets the browser cache index.html / CSS / JS between
edits, so a preview can mix old and new files. This sends `no-store` instead.
"""
import json
import os
import subprocess
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
KEY = "tickblock-preview-v2"

DEMO_PAGE = """<!doctype html><meta charset="utf-8"><script>
const KEY = %s, old = localStorage.getItem(KEY);
if (old !== null && localStorage.getItem(KEY + '-before-demo') === null) localStorage.setItem(KEY + '-before-demo', old);
localStorage.setItem(KEY, %s);
location.replace('/');
</script>"""


class NoCache(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".css": "text/css"}

    def do_GET(self):
        if self.path.split("?")[0] != "/demo":
            return super().do_GET()
        data = subprocess.run(["node", str(ROOT / "scripts" / "demo-data.js")], capture_output=True, text=True, encoding="utf-8", check=True).stdout
        body = (DEMO_PAGE % (json.dumps(KEY), json.dumps(data).replace("</", "<\\/"))).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    # PORT (set by the preview pane when the configured port is taken) wins over the argument.
    port = int(os.environ.get("PORT") or (sys.argv[1] if len(sys.argv) > 1 else 5174))
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(NoCache, directory=str(SRC)))
    print(f"Previewing {SRC} at http://127.0.0.1:{port}  (demo data: http://127.0.0.1:{port}/demo)")
    server.serve_forever()
