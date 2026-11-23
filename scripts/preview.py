"""Serve src/ for browser previews with caching turned off.

    python scripts/preview.py [port]      (default 5174)

`python -m http.server` lets the browser cache index.html / CSS / JS between
edits, so a preview can mix old and new files. This sends `no-store` instead.
"""
import os
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "src"


class NoCache(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".css": "text/css"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    # PORT (set by the preview pane when the configured port is taken) wins over the argument.
    port = int(os.environ.get("PORT") or (sys.argv[1] if len(sys.argv) > 1 else 5174))
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(NoCache, directory=str(SRC)))
    print(f"Previewing {SRC} at http://127.0.0.1:{port}")
    server.serve_forever()
