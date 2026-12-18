"""Preview, build, scaffold, and check the Antora + Hugo documentation site."""

import argparse
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from urllib.parse import unquote, urljoin, urlsplit

ROOT = Path(__file__).resolve().parents[1]


def tool_env(source=ROOT):
    environment = os.environ.copy()
    for base in (source, ROOT):
        tools = base / ".tools"
        if tools.is_dir():
            environment["PATH"] = str(tools) + os.pathsep + environment["PATH"]
    return environment


def hugo(args, source=ROOT):
    environment = tool_env(source)
    executable = shutil.which("hugo", path=environment["PATH"])
    if executable is None:
        raise FileNotFoundError(2, "Hugo is unavailable", "hugo")
    subprocess.run([executable, *args], cwd=source, env=environment, check=True)


def prepare(source, stage, base_url=None):
    environment = tool_env(source)
    node = shutil.which("node", path=environment["PATH"])
    if node is None:
        raise FileNotFoundError(2, "Node.js is unavailable", "node")
    cmd = [node, str(ROOT / "tools" / "antora-prepare.mjs"), "--source", str(source), "--stage", str(stage)]
    if base_url:
        cmd.extend(["--base-url", base_url])
    result = subprocess.run(cmd, cwd=source, env=environment, capture_output=True, text=True, check=True)
    return Path(result.stdout.strip().splitlines()[-1])


def configured_base_url(source=ROOT):
    environment = tool_env(source)
    node = shutil.which("node", path=environment["PATH"])
    if node is None:
        raise FileNotFoundError(2, "Node.js is unavailable", "node")
    result = subprocess.run(
        [node, str(ROOT / "tools" / "antora-prepare.mjs"), "--source", str(source), "--print-url"],
        cwd=source, env=environment, capture_output=True, text=True, check=True,
    )
    return result.stdout.strip()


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
    stage = Path(tempfile.mkdtemp(prefix=".hugo-stage-", dir=source))
    try:
        cfg = prepare(source, stage, base_url)
        hugo(["build", "--config", str(cfg), "--panicOnWarning", "--baseURL", base_url,
              "--destination", str(destination)], source)
        errors = check(destination, base_url)
        if errors:
            raise ValueError("\n".join(errors))
        print("Local links, assets, and anchors checked.", flush=True)
    finally:
        shutil.rmtree(stage, ignore_errors=True)


def publish(base_url, source=ROOT, destination=None):
    output = destination.resolve() if destination else (source / "public")
    lock = source / ".publish.lock"
    lock.touch(exist_ok=False)
    try:
        with tempfile.TemporaryDirectory(prefix=".publish-", dir=source) as work:
            staging = Path(work) / "site"
            previous = source / (Path(work).name + "-previous")
            build(staging, base_url, source)
            if output.is_symlink() or (output.exists() and output.resolve() != output):
                raise ValueError("Output directory must be a real local directory.")
            if output.exists():
                if not output.is_dir():
                    raise ValueError("Output path must be a directory.")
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


def preview(source=ROOT):
    stage = source / ".hugo"
    cfg = prepare(source, stage)
    environment = tool_env(source)
    node = shutil.which("node", path=environment["PATH"])
    watcher = subprocess.Popen(
        [node, str(ROOT / "tools" / "antora-prepare.mjs"), "--source", str(source), "--stage", str(stage), "--watch"],
        cwd=source, env=environment,
    )
    try:
        hugo(["server", "--config", str(cfg), "--disableFastRender", "--renderToMemory", "--noHTTPCache"], source)
    finally:
        if watcher.poll() is None:
            watcher.terminate()
            try:
                watcher.wait(timeout=3)
            except subprocess.TimeoutExpired:
                watcher.kill()


def _ensure_nav_entry(antora_file, mod_dir, mod_name, page_rel):
    nav_file = mod_dir / "nav.adoc"
    if not nav_file.is_file():
        title = mod_name.replace("-", " ").title()
        nav_file.write_text(f".{title}\n", encoding="utf-8")
    nav_text = nav_file.read_text(encoding="utf-8")
    entry = f"* xref:{page_rel}[]"
    if f"xref:{page_rel}[" not in nav_text:
        nav_file.write_text(nav_text.rstrip() + "\n" + entry + "\n", encoding="utf-8")
    antora_text = antora_file.read_text(encoding="utf-8")
    nav_ref = f"modules/{mod_name}/nav.adoc"
    if nav_ref not in antora_text:
        if "\nnav:" in antora_text:
            antora_text = antora_text.rstrip() + f"\n  - {nav_ref}\n"
        else:
            antora_text = antora_text.rstrip() + f"\nnav:\n  - {nav_ref}\n"
        antora_file.write_text(antora_text, encoding="utf-8")


def _find_manifest(directory):
    for name in ("component.yml", "antora.yml"):
        candidate = directory / name
        if candidate.is_file():
            return candidate
    return None


def new_page(relative_path, title, weight=100, source=ROOT):
    """Create a new AsciiDoc page in modular component layout (or Hugo fallback)."""
    clean = relative_path.strip("/").replace("\\", "/")
    if clean.endswith(".adoc"):
        clean = clean[:-5]
    parts = [part for part in clean.split("/") if part]
    if not parts or any(not part.replace("-", "").replace("_", "").isalnum() or part != part.lower() for part in parts):
        raise ValueError("Use lowercase letters, numbers, and hyphens for folder and file names.")

    content_root = source / "content"
    manifest = _find_manifest(content_root / parts[0] / parts[1]) if len(parts) >= 4 else None
    if manifest is not None:
        comp, ver, mod, *rest = parts
        ver_dir = content_root / comp / ver
        mod_dir = ver_dir / "modules" / mod
        pages_dir = mod_dir / "pages"
        target = pages_dir.joinpath(*rest[:-1], f"{rest[-1]}.adoc")
        if target.exists():
            raise ValueError(f"Page already exists: {target.relative_to(source)}")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(
            f"= {title}\n"
            ":page-description: Summarize what readers can do on this page.\n\n"
            "== Overview\n\n"
            "Add your documentation content here.\n",
            encoding="utf-8",
        )
        _ensure_nav_entry(manifest, mod_dir, mod, "/".join(rest) + ".adoc")
        print(f"Created {target.relative_to(source)}")
        return target

    # Classic Hugo folder fallback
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


def new_component(slug, title, version="v1", version_title="Version 1", source=ROOT):
    """Scaffold a new component with component.yml, nav.adoc, and starter page."""
    clean = slug.strip("/").lower()
    if not clean or not clean.replace("-", "").isalnum():
        raise ValueError("Component folder name must use lowercase letters, numbers, and hyphens.")
    comp_dir = source / "content" / clean
    if comp_dir.exists():
        raise ValueError(f"Component already exists: {comp_dir.relative_to(source)}")
    ver_dir = comp_dir / version
    mod_dir = ver_dir / "modules" / "overview"
    pages_dir = mod_dir / "pages"
    pages_dir.mkdir(parents=True, exist_ok=True)
    ver_num = version.lstrip("v") or version
    (ver_dir / "component.yml").write_text(
        f"name: {clean}\n"
        f"title: {title}\n"
        f"description: Documentation for {title}.\n"
        f'version: "{ver_num}"\n'
        f"display_version: {version_title}\n"
        "nav:\n"
        "  - modules/overview/nav.adoc\n",
        encoding="utf-8",
    )
    (mod_dir / "nav.adoc").write_text(".Overview\n* xref:getting-started.adoc[]\n", encoding="utf-8")
    (pages_dir / "getting-started.adoc").write_text(
        f"= Get started with {title}\n"
        f":page-description: Learn how to set up and use {title}.\n\n"
        "== Prerequisites\n\n"
        "* Item one\n\n"
        "== Next steps\n\n"
        "Add your first procedure here.\n",
        encoding="utf-8",
    )
    print(f"Created component {comp_dir.relative_to(source)}")
    return comp_dir


def new_version(component, version, title=None, from_version=None, notice=None, source=ROOT):
    """Create a new version folder, optionally cloning an existing version."""
    comp_dir = source / "content" / component.strip("/")
    if not comp_dir.is_dir():
        raise ValueError(f"Component does not exist: {comp_dir.relative_to(source)}")
    target = comp_dir / version.strip("/")
    if target.exists():
        raise ValueError(f"Version already exists: {target.relative_to(source)}")
    version_title = title or version.upper()
    ver_num = version.lstrip("v") or version

    if from_version:
        prior = comp_dir / from_version.strip("/")
        if not prior.is_dir():
            raise ValueError(f"Source version does not exist: {prior.relative_to(source)}")
        shutil.copytree(prior, target)
        target_manifest = _find_manifest(target)
        if target_manifest is not None:
            yml = target_manifest.read_text(encoding="utf-8")
            yml = re.sub(r"(?m)^version:.*$", f'version: "{ver_num}"', yml)
            yml = re.sub(r"(?m)^display_version:.*$", f"display_version: {version_title}", yml)
            yml = re.sub(r"(?m)^release_notice:.*\n?", "", yml)
            target_manifest.write_text(yml, encoding="utf-8")
            prior_manifest = _find_manifest(prior)
            if notice and prior_manifest is not None:
                prior_yml = prior_manifest.read_text(encoding="utf-8")
                if "release_notice:" not in prior_yml:
                    prior_yml = prior_yml.rstrip() + f"\nrelease_notice: {notice}\n"
                    prior_manifest.write_text(prior_yml, encoding="utf-8")
            print(f"Created version {target.relative_to(source)}")
            return target
        if notice and (prior / "_index.adoc").is_file():
            prior_text = (prior / "_index.adoc").read_text(encoding="utf-8")
            if "releaseNotice:" not in prior_text:
                prior_text = prior_text.replace("\n---", f"\nparams:\n  releaseNotice: {notice}\n---", 1)
                (prior / "_index.adoc").write_text(prior_text, encoding="utf-8")
    else:
        mod_dir = target / "modules" / "overview"
        (mod_dir / "pages").mkdir(parents=True, exist_ok=True)
        (mod_dir / "nav.adoc").write_text(".Overview\n", encoding="utf-8")
        (target / "component.yml").write_text(
            f"name: {component.strip('/')}\n"
            f"title: {component.strip('/').replace('-', ' ').title()}\n"
            f'version: "{ver_num}"\n'
            f"display_version: {version_title}\n"
            "nav:\n"
            "  - modules/overview/nav.adoc\n",
            encoding="utf-8",
        )
    print(f"Created version {target.relative_to(source)}")
    return target


def doctor(source=ROOT):
    """Check Hugo, Node.js, Asciidoctor, and site configuration."""
    env = tool_env(source)
    checks = []
    for cmd in ("hugo", "node", "asciidoctor"):
        exe = shutil.which(cmd, path=env["PATH"])
        if not exe:
            raise FileNotFoundError(2, f"{cmd} is not installed", cmd)
        out = subprocess.run([exe, "--version"] if cmd != "hugo" else [exe, "version"],
                             env=env, capture_output=True, text=True, check=True)
        checks.append(f"{cmd}: {out.stdout.strip().splitlines()[0]}")
    if not (source / "site.yml").is_file() and not (source / "hugo.toml").is_file():
        raise ValueError("Missing site.yml or hugo.toml in project root.")
    if not (source / "content").is_dir():
        raise ValueError("Missing content/ directory in project root.")
    for line in checks:
        print(line)
    print("Environment check passed.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("preview", "check", "build", "new", "new-component", "new-version", "doctor"))
    parser.add_argument("target", nargs="?", help="Path or component name for scaffolding commands.")
    parser.add_argument("title", nargs="?", help="Title or version name for scaffolding commands.")
    parser.add_argument("--weight", type=int, default=100, help="Sort weight for fallback pages (default: 100).")
    parser.add_argument("--from-version", help="Existing version folder to clone in 'new-version'.")
    parser.add_argument("--notice", help="Optional release_notice to add to the previous version.")
    parser.add_argument("--base-url", help="Override the site address for a check or build.")
    parser.add_argument("--destination", type=Path, help="Output folder for build (default: public/).")
    args = parser.parse_args()
    try:
        if args.action == "doctor":
            doctor()
        elif args.action == "new":
            if not args.target or not args.title:
                parser.error("Usage: python tools/site.py new <component/version/module/page> \"Page title\"")
            new_page(args.target, args.title, args.weight)
        elif args.action == "new-component":
            if not args.target or not args.title:
                parser.error("Usage: python tools/site.py new-component <slug> \"Component title\"")
            new_component(args.target, args.title)
        elif args.action == "new-version":
            if not args.target or not args.title:
                parser.error("Usage: python tools/site.py new-version <component> <version-slug> [--from-version v1]")
            new_version(args.target, args.title, from_version=args.from_version, notice=args.notice)
        elif args.action == "preview":
            if args.base_url:
                parser.error("--base-url applies to check and build.")
            preview()
        else:
            base = args.base_url or configured_base_url(ROOT)
            url = urlsplit(base)
            if url.scheme not in ("http", "https") or not url.netloc or url.query or url.fragment or not url.path.endswith("/"):
                raise ValueError("Set site.url in site.yml to a complete URL ending in /.")
            if args.action == "check":
                with tempfile.TemporaryDirectory() as temporary:
                    build(Path(temporary), base)
            else:
                if url.hostname == "example.org":
                    raise ValueError("Set site.url in site.yml to the address where the site will be hosted.")
                publish(base, ROOT, args.destination)
                if not args.destination:
                    print("Upload the contents of public/ to your static web host.")
    except FileExistsError as error:
        if error.filename and Path(error.filename).name == ".publish.lock":
            parser.exit(1, "A publish build is already running. If it was interrupted, remove .publish.lock and retry.\n")
        raise
    except FileNotFoundError as error:
        parser.exit(1, f"Could not find {error.filename}. Check the setup steps in README.md.\n")
    except subprocess.CalledProcessError as error:
        parser.exit(error.returncode, "Build command failed. See output above.\n")
    except ValueError as error:
        parser.exit(1, f"{error}\n")
    except OSError as error:
        parser.exit(1, f"{error}\n")
    except KeyboardInterrupt:
        parser.exit(130)


if __name__ == "__main__":
    main()
