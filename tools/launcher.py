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

from tools.site import ROOT, new_component, new_page, new_version, prepare, tool_env


def preview():
    with socket.socket() as address:
        address.bind(("127.0.0.1", 0))
        port = address.getsockname()[1]

    environment = tool_env(ROOT)
    hugo = shutil.which("hugo", path=environment["PATH"])
    node = shutil.which("node", path=environment["PATH"])
    if hugo is None or node is None:
        raise ValueError("Install Hugo and Node.js using the setup steps in README.md.")

    stage = ROOT / ".hugo"
    cfg = prepare(ROOT, stage)
    url = f"http://127.0.0.1:{port}/"
    log = Path(tempfile.gettempdir()) / f"modular-docs-preview-{port}.log"
    watcher = subprocess.Popen(
        [node, str(ROOT / "tools" / "antora-prepare.mjs"), "--source", str(ROOT), "--stage", str(stage), "--watch"],
        cwd=ROOT, env=environment,
    )
    with log.open("w", encoding="utf-8") as output:
        process = subprocess.Popen(
            [hugo, "server", "--config", str(cfg), "--bind", "127.0.0.1", "--port", str(port),
             "--renderToMemory", "--disableFastRender", "--noHTTPCache"],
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
            if watcher.poll() is None:
                watcher.terminate()


def edit(path):
    subprocess.Popen(["notepad.exe", str(ROOT / path)], cwd=ROOT)


def create_page():
    path = input("Enter page path under content/ (e.g. field-guide/v2/start/my-page): ").strip()
    title = input("Enter page title: ").strip()
    if not path or not title:
        return
    created = new_page(path, title)
    edit(created.relative_to(ROOT))


def create_component():
    slug = input("Enter component folder name (lowercase, e.g. api-guide): ").strip()
    title = input("Enter component title (e.g. API Guide): ").strip()
    if not slug or not title:
        return
    comp = new_component(slug, title)
    edit((comp / "v1" / "modules" / "overview" / "pages" / "getting-started.adoc").relative_to(ROOT))


def create_version():
    component = input("Enter component folder name (e.g. field-guide): ").strip()
    version = input("Enter new version folder (e.g. v3): ").strip()
    from_version = input("Copy from existing version (optional, e.g. v2): ").strip() or None
    if not component or not version:
        return
    new_version(component, version, from_version=from_version)


def check_site():
    subprocess.run([sys.executable, str(ROOT / "tools/site.py"), "check"], cwd=ROOT)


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


def main():
    if os.name != "nt":
        raise SystemExit("This menu runs on Windows. See README.md for command-line steps.")
    actions = {
        "1": preview,
        "2": create_page,
        "3": create_component,
        "4": create_version,
        "5": check_site,
        "6": publish,
        "7": lambda: edit("site.yml" if (ROOT / "site.yml").is_file() else "hugo.toml"),
    }
    while True:
        print(
            "\n1. Preview website"
            "\n2. Create a new page"
            "\n3. Create a new component"
            "\n4. Create a new version"
            "\n5. Validate links and anchors"
            "\n6. Build website for upload"
            "\n7. Edit site settings"
            "\n0. Exit",
            flush=True,
        )
        try:
            choice = input("Choose an option: ").strip()
            if choice == "0":
                return
            action = actions.get(choice)
            if action:
                action()
            else:
                print("Enter a number from 0 to 7.")
        except (KeyboardInterrupt, EOFError):
            return
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            print(error)


if __name__ == "__main__":
    main()
