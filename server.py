#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GeoWrisX — reference backend for publishing site content.

GitHub Pages can only read static files. This tiny server adds the one thing a
static host cannot do: verify an admin password on the server before writing
data/content.json.

    GET  /api/health       -> {"ok": true, ...}
    GET  /api/content      -> data/content.json
    POST /api/content      -> write data/content.json (Basic auth)

Everything else is served straight from this folder, so the same directory
works for `python -m http.server` and for this script.

Usage:
    python server.py [--host 0.0.0.0] [--port 8080] [--open]
                     [--admin-user NAME] [--admin-pass PASS]

The admin password can also come from GEOWRISX_ADMIN_PASS. Defaults match the
login shown in README (change them for anything beyond a local demo).
"""

import argparse
import base64
import hmac
import json
import os
import sys
import tempfile
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
CONTENT = os.path.join(ROOT, "data", "content.json")
DEFAULT_USER = "GeoWrisX"
DEFAULT_PASS = "CCLP001"
MAX_BYTES = 512 * 1024


def read_content():
    try:
        with open(CONTENT, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as exc:
        return {"error": str(exc)}


def write_content(obj):
    """Write atomically so a dropped request cannot leave a half file."""
    os.makedirs(os.path.dirname(CONTENT), exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix="content-", suffix=".json", dir=os.path.dirname(CONTENT))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
            json.dump(obj, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
        os.replace(tmp, CONTENT)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


class Handler(SimpleHTTPRequestHandler):
    server_version = "GeoWrisX/1.0"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    # ---------------------------------------------------------------- helpers
    def send_json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def authorized(self):
        header = self.headers.get("Authorization", "")
        if not header.startswith("Basic "):
            return False
        try:
            raw = base64.b64decode(header[6:]).decode("utf-8")
            user, _, password = raw.partition(":")
        except (ValueError, UnicodeDecodeError):
            return False
        good_user = hmac.compare_digest(user.encode(), self.server.admin_user.encode())
        good_pass = hmac.compare_digest(password.encode(), self.server.admin_pass.encode())
        return good_user and good_pass

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    # ---------------------------------------------------------------- routes
    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/health":
            self.send_json({"ok": True, "content": os.path.exists(CONTENT)})
            return
        if path == "/api/content":
            self.send_json(read_content())
            return
        if path.startswith("/api/"):
            self.send_json({"error": "not found"}, 404)
            return
        super().do_GET()

    def do_POST(self):
        path = urlparse(self.path).path
        if path != "/api/content":
            self.send_json({"error": "not found"}, 404)
            return
        if not self.authorized():
            self.send_response(401)
            self.send_header("WWW-Authenticate", 'Basic realm="GeoWrisX"')
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(b'{"error":"unauthorized"}')
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BYTES:
            self.send_json({"error": "bad length"}, 400)
            return
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError) as exc:
            self.send_json({"error": "invalid json: %s" % exc}, 400)
            return
        if not isinstance(payload, dict):
            self.send_json({"error": "content must be a JSON object"}, 400)
            return
        try:
            write_content(payload)
        except OSError as exc:
            self.send_json({"error": "write failed: %s" % exc}, 500)
            return
        self.send_json({"ok": True})

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


def main():
    parser = argparse.ArgumentParser(description="GeoWrisX static site + content publishing API")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--open", action="store_true", help="open the site in a browser")
    parser.add_argument("--admin-user", default=DEFAULT_USER)
    parser.add_argument("--admin-pass", default=os.environ.get("GEOWRISX_ADMIN_PASS", DEFAULT_PASS))
    args = parser.parse_args()

    httpd = ThreadingHTTPServer((args.host, args.port), Handler)
    httpd.admin_user = args.admin_user
    httpd.admin_pass = args.admin_pass

    url = "http://%s:%d/index.html" % ("127.0.0.1" if args.host in ("0.0.0.0", "") else args.host, args.port)
    print("GeoWrisX serving %s" % ROOT)
    print("  site  : %s" % url)
    print("  admin : %s" % url.replace("index.html", "admin.html"))
    print("  API   : GET/POST /api/content")
    if args.open:
        webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
