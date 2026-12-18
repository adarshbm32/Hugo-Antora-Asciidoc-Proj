"""Create the standalone theme and the configured Windows starter archives."""

import argparse
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
THEME = "modular-asciidoc-docs"
STARTER = "modular-asciidoc-starter"

BASE_HUGO_TOML = """baseURL = 'https://example.org/'
languageCode = 'en'
title = 'Documentation'
disableKinds = ['taxonomy', 'term', 'RSS']

[outputs]
home = ['html', 'json']

[security.exec]
allow = ['^asciidoctor$']

[markup.asciidocExt]
safeMode = 'server'

[markup.asciidocExt.attributes]
toc = ''
toclevels = '3'
'idprefix' = ''
'idseparator' = '-'
experimental = ''
sectanchors = ''
'figure-caption!' = ''
"""


def copy_tree(source, target):
    shutil.copytree(source, target, dirs_exist_ok=True)


def write_config(path, text):
    path.write_text(text, encoding="utf-8")


def make_packages(root, media):
    theme = root / THEME
    starter = root / STARTER
    for name in ("layouts", "archetypes"):
        copy_tree(ROOT / name, theme / name)
    shutil.copytree(ROOT / "static", theme / "static", ignore=shutil.ignore_patterns("files"))
    (theme / "content").mkdir()
    shutil.copyfile(ROOT / "content/search.adoc", theme / "content/search.adoc")
    shutil.copyfile(ROOT / "release/theme.toml", theme / "theme.toml")
    shutil.copyfile(ROOT / "release/theme-readme.md", theme / "README.md")
    shutil.copyfile(ROOT / "docs/architecture.md", theme / "UPSTREAM.md")
    shutil.copyfile(ROOT / "docs/design-review.md", theme / "DEPENDENCIES.md")
    license_file = ROOT / "LICENSE"
    if license_file.is_file():
        shutil.copyfile(license_file, theme / "LICENSE")
    if media:
        (theme / "images").mkdir()
        for name, dimensions in (("screenshot.png", (1500, 1000)), ("tn.png", (900, 600))):
            image = (media / name).read_bytes()
            if len(image) < 24 or not image.startswith(b"\x89PNG\r\n\x1a\n") or struct.unpack(">II", image[16:24]) != dimensions:
                raise ValueError(f"{name} must be a {dimensions[0]}×{dimensions[1]} PNG.")
            (theme / "images" / name).write_bytes(image)

    site_config = f"theme = '{THEME}'\n" + BASE_HUGO_TOML
    write_config(theme / "hugo-modular-asciidoc.example.toml", site_config)
    example = theme / "exampleSite"
    example.mkdir(parents=True)
    with tempfile.TemporaryDirectory(prefix=".pkg-stage-", dir=ROOT) as stage_tmp:
        subprocess.run(
            ["node", str(ROOT / "tools" / "antora-prepare.mjs"),
             "--source", str(ROOT), "--stage", stage_tmp, "--base-url", "https://example.com/"],
            cwd=ROOT, check=True, capture_output=True, text=True,
        )
        stage_path = Path(stage_tmp)
        for name in ("content", "data", "partials", "examples"):
            if (stage_path / name).is_dir():
                copy_tree(stage_path / name, example / name)
        (example / "content/search.adoc").unlink(missing_ok=True)
        for src in (ROOT / "static/files", stage_path / "static/files"):
            if src.is_dir():
                copy_tree(src, example / "static/files")
    for name in ("snippets", "examples"):
        if (ROOT / name).is_dir():
            copy_tree(ROOT / name, example / name)
    (example / "docs").mkdir()
    shutil.copyfile(ROOT / "docs/authoring.md", example / "docs/authoring.md")
    write_config(example / "config.toml",
                 "themesDir = '../..'\n" + site_config.replace("https://example.org/", "https://example.com/"))

    (starter / "themes").mkdir(parents=True)
    shutil.copytree(theme, starter / "themes" / THEME,
                    ignore=shutil.ignore_patterns("exampleSite", "images"))
    for name in ("content", "snippets", "examples", "docs"):
        if (ROOT / name).is_dir():
            copy_tree(ROOT / name, starter / name)
    (starter / "content/search.adoc").unlink(missing_ok=True)
    copy_tree(ROOT / "static/files", starter / "static/files")
    if (ROOT / "site.yml").is_file():
        shutil.copyfile(ROOT / "site.yml", starter / "site.yml")
    if (ROOT / "package.json").is_file():
        shutil.copyfile(ROOT / "package.json", starter / "package.json")
    if (ROOT / "bin").is_dir():
        copy_tree(ROOT / "bin", starter / "bin")
    shutil.copyfile(ROOT / ".gitignore", starter / ".gitignore")
    shutil.copyfile(ROOT / "release/starter-readme.md", starter / "README.md")
    shutil.copyfile(ROOT / "README.md", starter / "MANUAL.md")
    shutil.copyfile(ROOT / "release/Start Docs.cmd", starter / "Start Docs.cmd")
    if license_file.is_file():
        shutil.copyfile(license_file, starter / "LICENSE")
    (starter / "tools").mkdir()
    for name in ("site.py", "setup.ps1", "launcher.py", "test_site.py", "verify_browser.py",
                 "antora-prepare.mjs", "asciidoctor-cli.mjs", "browser-test.cjs", "package.json", "package-lock.json"):
        shutil.copyfile(ROOT / "tools" / name, starter / "tools" / name)
    return theme, starter


def archive(folder, destination):
    output = destination / f"{folder.name}.zip"
    with ZipFile(output, "w", compression=ZIP_DEFLATED) as package:
        for file in sorted(folder.rglob("*")):
            if file.is_file():
                relative = file.relative_to(folder.parent).as_posix()
                entry = ZipInfo(relative, date_time=(2020, 1, 1, 0, 0, 0))
                package.writestr(entry, file.read_bytes(), compress_type=ZIP_DEFLATED)
    print(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path, help="Folder for both ZIP files")
    parser.add_argument("--media", type=Path, help="Folder with screenshot.png and tn.png")
    args = parser.parse_args()
    destination = args.destination.resolve()
    destination.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as temporary:
        for folder in make_packages(Path(temporary), args.media):
            archive(folder, destination)


if __name__ == "__main__":
    main()
