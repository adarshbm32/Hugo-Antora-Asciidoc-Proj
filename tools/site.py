"""Preview, build, and check the documentation site."""

import argparse
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import tomllib
from urllib.parse import unquote, urljoin, urlsplit

ROOT = Path(__file__).resolve().parents[1]


def hugo(args, source=ROOT):
    environment = os.environ.copy()
    tools = source / ".tools"
    if (tools / "hugo.exe").is_file():
        environment["PATH"] = str(tools) + os.pathsep + environment["PATH"]
    executable = shutil.which("hugo", path=environment["PATH"])
    if executable is None:
        raise FileNotFoundError(2, "Hugo is unavailable", "hugo")
    subprocess.run([executable, *args], cwd=source, env=environment, check=True)


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__(convert_charrefs=True)
        self.ids = set()
        self.duplicates = set()
        self.links = []
        self.feed(path.read_text(encoding="utf-8"))
        self.close()

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        anchors = {attributes.get("id")}
        if tag == "a":
            anchors.add(attributes.get("name"))
        for anchor in anchors - {None, ""}:
            if anchor in self.ids:
                self.duplicates.add(anchor)
            self.ids.add(anchor)
        for attribute in ("href", "src", "data-index"):
            if attributes.get(attribute):
                self.links.append(attributes[attribute])


def check(directory, base_url):
    """Return errors for broken local destinations and duplicate anchors."""
    root = directory.resolve()
    base = urlsplit(base_url)
    prefix = unquote(base.path).rstrip("/") + "/"
    pages = {path: Page(path) for path in sorted(root.rglob("*.html"))}
    if root / "index.html" not in pages:
        return ["The build did not generate a home page."]
    errors = []
    for path, page in pages.items():
        relative = path.relative_to(root).as_posix()
        page_url = urljoin(base_url, relative.removesuffix("index.html")
                           if path.name == "index.html" else relative)
        for duplicate in sorted(page.duplicates):
            errors.append(f"{relative}: duplicate ID {duplicate!r}")
        for link in page.links:
            target = urlsplit(urljoin(page_url, link))
            if target.scheme != base.scheme or target.netloc != base.netloc:
                continue
            url_path = unquote(target.path)
            if not url_path.startswith(prefix):
                errors.append(f"{relative}: outside the published site: {link}")
                continue
            destination = (root / url_path[len(prefix):]).resolve()
            if destination.is_dir():
                destination /= "index.html"
            if not destination.is_relative_to(root) or not destination.is_file():
                errors.append(f"{relative}: missing destination: {link}")
            elif target.fragment and destination in pages:
                if unquote(target.fragment) not in pages[destination].ids:
                    errors.append(f"{relative}: missing anchor: {link}")
    index = root / "index.json"
    if index.is_file():
        for item in json.loads(index.read_text(encoding="utf-8")):
            path = unquote(urlsplit(item["url"]).path)
            target = (root / path[len(prefix):] / "index.html").resolve()
            if not path.startswith(prefix) or target not in pages:
                errors.append(f"index.json: missing search result page: {item['url']}")
            else:
                for heading in item.get("headings", []):
                    if unquote(heading["id"]) not in pages[target].ids:
                        errors.append(f"index.json: missing search result anchor: {item['url']}#{heading['id']}")
    return errors


def build(destination, base_url, source=ROOT):
    hugo(["build", "--panicOnWarning", "--baseURL", base_url,
          "--destination", str(destination)], source)
    errors = check(destination, base_url)
    if errors:
        raise ValueError("\n".join(errors))
    print("Local links, assets, and anchors checked.", flush=True)


def publish(base_url, source=ROOT):
    output = source / "public"
    lock = source / ".publish.lock"
    lock.touch(exist_ok=False)
    try:
        with tempfile.TemporaryDirectory(prefix=".publish-", dir=source) as work:
            staging = Path(work) / "site"
            previous = source / (Path(work).name + "-previous")
            build(staging, base_url, source)
            if output.is_symlink() or output.resolve() != output:
                raise ValueError("public/ must be a local directory.")
            if output.exists():
                if not output.is_dir():
                    raise ValueError("public/ must be a directory.")
                output.rename(previous)
            try:
                staging.rename(output)
            except OSError:
                if previous.exists():
                    try:
                        previous.rename(output)
                    except OSError as restore_error:
                        raise ValueError(f"Previous output saved in {previous}.") from restore_error
                raise
            if previous.exists():
                try:
                    shutil.rmtree(previous)
                except OSError as error:
                    print(f"Previous output is still in {previous}: {error}")
    finally:
        lock.unlink()


def new_page(relative_path, title, weight=100, source=ROOT):
    """Create a new AsciiDoc page and any missing section _index.adoc files."""
    clean = relative_path.strip("/").replace("\\", "/")
    if clean.endswith(".adoc"):
        clean = clean[:-5]
    parts = [part for part in clean.split("/") if part]
    if not parts or any(not part.replace("-", "").replace("_", "").isalnum() or part != part.lower() for part in parts):
        raise ValueError("Use lowercase letters, numbers, and hyphens for folder and file names.")
    content_root = source / "content"
    target = content_root.joinpath(*parts[:-1], f"{parts[-1]}.adoc")
    if target.exists():
        raise ValueError(f"Page already exists: {target.relative_to(source)}")
    target.parent.mkdir(parents=True, exist_ok=True)
    current_dir = content_root
    for segment in parts[:-1]:
        current_dir = current_dir / segment
        index_file = current_dir / "_index.adoc"
        if not index_file.exists():
            section_title = segment.replace("-", " ").title()
            index_file.write_text(f"---\ntitle: {section_title}\n---\n", encoding="utf-8")
    target.write_text(
        f"---\ntitle: {title}\nweight: {weight}\n---\n\n"
        "Write one sentence that summarizes what readers can do on this page.\n\n"
        "== Overview\n\n"
        "Add your documentation content here.\n",
        encoding="utf-8",
    )
    print(f"Created {target.relative_to(source)}")
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("preview", "check", "build", "new"))
    parser.add_argument("target", nargs="?", help="Content path for 'new' (e.g. field-guide/v2/start/my-page).")
    parser.add_argument("title", nargs="?", help="Page title for 'new'.")
    parser.add_argument("--weight", type=int, default=100, help="Sort weight for 'new' (default: 100).")
    parser.add_argument("--base-url", help="Override the site address for a check or build.")
    args = parser.parse_args()
    try:
        if args.action == "new":
            if not args.target or not args.title:
                parser.error("Usage: python tools/site.py new <folder/page-name> \"Page title\"")
            new_page(args.target, args.title, args.weight)
        elif args.action == "preview":
            if args.base_url:
                parser.error("--base-url applies to check and build.")
            hugo(["server", "--disableFastRender", "--renderToMemory"])
        else:
            base = args.base_url or tomllib.loads((ROOT / "hugo.toml").read_text(encoding="utf-8"))["baseURL"]
            url = urlsplit(base)
            if url.scheme not in ("http", "https") or not url.netloc or url.query or url.fragment or not url.path.endswith("/"):
                raise ValueError("Set baseURL in hugo.toml to a complete URL ending in /.")
            if args.action == "check":
                with tempfile.TemporaryDirectory() as temporary:
                    build(Path(temporary), base)
            else:
                if url.hostname == "example.org":
                    raise ValueError("Set baseURL in hugo.toml to the address where the site will be hosted.")
                publish(base)
                print("Upload the contents of public/ to your static web host.")
    except FileExistsError as error:
        if error.filename and Path(error.filename).name == ".publish.lock":
            parser.exit(1, "A publish build is already running. If it was interrupted, remove .publish.lock and retry.\n")
        raise
    except FileNotFoundError as error:
        parser.exit(1, f"Could not find {error.filename}. Check the setup steps in README.md.\n")
    except subprocess.CalledProcessError as error:
        parser.exit(error.returncode, "Hugo stopped. See its output above.\n")
    except ValueError as error:
        parser.exit(1, f"{error}\n")
    except OSError as error:
        parser.exit(1, f"{error}\n")
    except KeyboardInterrupt:
        parser.exit(130)


if __name__ == "__main__":
    main()

