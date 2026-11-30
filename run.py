#!/usr/bin/env python3
"""Serve OSR Remote VTT locally and open it in the default browser.

The app is a static site, so any static file server works. This script simply
avoids CORS problems with ES modules and browser clipboard APIs by serving the
directory over http://127.0.0.1.
"""

from __future__ import annotations

import argparse
import functools
import http.server
import os
import socketserver
import threading
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt: str, *args) -> None:  # noqa: D401 - simple server log
        if args and str(args[1]) in {"200", "304"}:
            return
        super().log_message(fmt, *args)


def main() -> None:
    parser = argparse.ArgumentParser(description="Serve OSR Remote VTT on localhost.")
    parser.add_argument("--port", type=int, default=8123, help="Port to listen on (default: 8123)")
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default: 127.0.0.1; use 0.0.0.0 for LAN)")
    parser.add_argument("--no-browser", action="store_true", help="Do not open a browser window")
    args = parser.parse_args()

    handler = functools.partial(QuietHandler, directory=ROOT)
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    with socketserver.ThreadingTCPServer((args.host, args.port), handler) as httpd:
        url = f"http://127.0.0.1:{args.port}/"
        print("\n  OSR Remote VTT")
        print(f"  Serving {ROOT}")
        print(f"  Open:    {url}")
        if args.host == "0.0.0.0":
            print("  Also reachable from other devices on your local network.")
        print("  Stop with Ctrl+C\n")
        if not args.no_browser:
            threading.Timer(0.6, webbrowser.open, args=(url,)).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n  Server stopped.")


if __name__ == "__main__":
    main()
