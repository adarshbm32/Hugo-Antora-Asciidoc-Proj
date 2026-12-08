"""Windows menu for the documentation starter."""

import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from urllib.error import URLError
from urllib.request import urlopen
import webbrowser

from tools.site import ROOT, new_page


def preview():
    with socket.socket() as address:
        address.bind(("127.0.0.1", 0))
        port = address.getsockname()[1]

    environment = os.environ.copy()
    bundled_tools = ROOT / ".tools"
    if (bundled_tools / "hugo.exe").is_file():
        environment["PATH"] = str(bundled_tools) + os.pathsep + environment["PATH"]
    hugo = shutil.which("hugo", path=environment["PATH"])
    if hugo is None:
        raise ValueError("Install Hugo using the setup steps in README.md.")

    url = f"http://127.0.0.1:{port}/"
    log = Path(tempfile.gettempdir()) / f"modular-docs-preview-{port}.log"
    with log.open("w", encoding="utf-8") as output:
        process = subprocess.Popen(
            [hugo, "server", "--bind", "127.0.0.1", "--port", str(port),
             "--renderToMemory", "--disableFastRender"],
            cwd=ROOT, env=environment, stdout=output, stderr=subprocess.STDOUT,
            creationflags=subprocess.CREATE_NEW_PROCESS_GROUP,
        )
        try:
            for _ in range(80):
                if process.poll() is not None:
                    break
                try:
                    with urlopen(url, timeout=0.5) as response:
                        if response.status == 200:
                            print(f"Preview: {url}", flush=True)
                            print("Press Ctrl+C here to stop the preview and return to the menu.", flush=True)
                            webbrowser.open(url)
                            process.wait()
                            return
                except (URLError, TimeoutError):
                    time.sleep(0.25)
            raise ValueError(f"The preview could not start. See {log} for details.")
        except KeyboardInterrupt:
            pass
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=5)


def edit(path):
    subprocess.Popen(["notepad.exe", str(ROOT / path)], cwd=ROOT)


def publish():
    address = input("Enter the full address of your site: ").strip()
    if not address:
        return
    result = subprocess.run(
        [sys.executable, str(ROOT / "tools/site.py"), "build", "--base-url", address],
        cwd=ROOT,
    )
    if result.returncode == 0:
        os.startfile(ROOT / "public")


def create_page():
    path = input("Enter page path under content/ (e.g. field-guide/v2/start/my-page): ").strip()
    title = input("Enter page title: ").strip()
    if not path or not title:
        return
    created = new_page(path, title)
    edit(created.relative_to(ROOT))


def main():
    if os.name != "nt":
        raise SystemExit("This menu runs on Windows. See README.md for command-line steps.")
    actions = {
        "1": preview,
        "2": create_page,
        "3": lambda: edit("content/field-guide/v2/start/first-page.adoc"),
        "4": lambda: edit("hugo.toml"),
        "5": publish,
    }
    while True:
        print("\n1. Preview website\n2. Create a new page\n3. Edit the sample page\n4. Edit site settings"
              "\n5. Build website for upload\n0. Exit", flush=True)
        try:
            choice = input("Choose an option: ").strip()
            if choice == "0":
                return
            action = actions.get(choice)
            if action:
                action()
            else:
                print("Enter a number from 0 to 5.")
        except (KeyboardInterrupt, EOFError):
            return
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            print(error)


if __name__ == "__main__":
    main()

