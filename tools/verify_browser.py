"""Build and serve the production site for the browser checks."""

import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import subprocess
import tempfile
import threading

from tools.site import ROOT, build


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine", choices=("chromium", "firefox", "webkit"), default="chromium")
    parser.add_argument("--channel", help="Use an installed browser channel, such as chrome.")
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()

    class QuietHandler(SimpleHTTPRequestHandler):
        def log_message(self, format, *values):
            pass

    with tempfile.TemporaryDirectory() as temporary:
        host = Path(temporary)
        handler = partial(QuietHandler, directory=host)
        with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            base_url = f"http://127.0.0.1:{server.server_port}/manual/"
            build(host / "manual", base_url)
            serving = threading.Thread(target=server.serve_forever, daemon=True)
            serving.start()
            environment = os.environ.copy()
            environment.update(DOCS_TEST_URL=base_url, DOCS_TEST_ENGINE=args.engine)
            if args.channel:
                environment["DOCS_TEST_CHANNEL"] = args.channel
            if args.screenshots:
                environment["DOCS_TEST_SCREENSHOTS"] = str(args.screenshots.resolve())
            try:
                return subprocess.run(["node", "tools/browser-test.cjs"], cwd=ROOT,
                                      env=environment).returncode
            finally:
                server.shutdown()
                serving.join()


if __name__ == "__main__":
    raise SystemExit(main())

