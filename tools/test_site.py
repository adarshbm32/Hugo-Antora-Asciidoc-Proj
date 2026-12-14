"""Run with python -m unittest discover -s tools -v."""

from base64 import b64decode
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from tools.package_theme import make_packages
from tools.site import ROOT, build, check, doctor, new_component, new_page, new_version, publish


def copy_site(destination):
    for name in ("content", "layouts", "static", "examples", "snippets", "themes"):
        if (ROOT / name).is_dir():
            shutil.copytree(ROOT / name, destination / name)
    shutil.copyfile(ROOT / "hugo.toml", destination / "hugo.toml")


class SiteTests(unittest.TestCase):
    def test_build_with_subdirectory(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            build(root, "https://example.org/manual/")
            page = root / "field-guide/v2/start/first-page/index.html"
            html = page.read_text(encoding="utf-8")
            for expected in (
                'aria-current="page">Plan a field visit</a>',
                'aria-label="Breadcrumb"',
                'href="#pack-your-supplies"',
                '<details data-section="/field-guide" open>',
                'href="/manual/equipment/v1/reference/checklist/#essentials"',
                'href="/manual/field-guide/v1/start/first-page/">Version 1</a>',
                'href="/manual/files/visit-notes.txt"',
                'Check the weather before you leave.',
            ):
                with self.subTest(expected=expected):
                    self.assertIn(expected, html)
            checklist = (root / "field-guide/v2/start/visit-checklist/index.html").read_text(encoding="utf-8")
            self.assertIn('href="/manual/field-guide/v1/">Version 1 overview</a>', checklist)
            index = json.loads((root / "index.json").read_text(encoding="utf-8"))
            self.assertNotIn("Search documentation", {item["title"] for item in index})
            self.assertTrue(any("Riverside trail" in item["text"] for item in index))
            article = next(item for item in index if item["title"] == "Plan a field visit"
                           and "/v2/" in item["url"])
            self.assertEqual(article["component"], "Field Guide")
            self.assertEqual(article["version"], "/field-guide/v2")
            self.assertIn({"id": "pack-your-supplies", "title": "Pack your supplies"},
                          article["headings"])

    def test_reports_missing_page_fragment_asset_and_duplicate_id(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "index.html").write_text(
                '<main id="start"><p id="start"></p>'
                '<a href="absent/">Missing page</a>'
                '<a href="#absent">Missing section</a>'
                '<img src="/manual/absent.png"><a href="/wrong/">Wrong base</a>'
                '<a href="https://other.example/absent">External</a></main>',
                encoding="utf-8",
            )
            (root / "index.json").write_text(
                '[{"url":"/manual/","headings":[{"id":"absent"}]}]', encoding="utf-8"
            )
            self.assertEqual(check(root, "https://example.org/manual/"), [
                "index.html: duplicate ID 'start'",
                "index.html: missing destination: absent/",
                "index.html: missing anchor: #absent",
                "index.html: missing destination: /manual/absent.png",
                "index.html: outside the published site: /wrong/",
                "index.json: missing search result anchor: /manual/#absent",
            ])

    def test_publication_validates_before_replacing_existing_output(self):
        with tempfile.TemporaryDirectory() as temporary:
            source = Path(temporary)
            copy_site(source)
            with patch.dict(os.environ, {"PATH": str(ROOT / ".tools") + os.pathsep + os.environ["PATH"]}):
                article = source / "content" / "field-guide" / "v2" / "start" / "first-page.adoc"
                original = article.read_text(encoding="utf-8")
                image = source / "static" / "files" / "pixel.png"
                image.write_bytes(b64decode(
                    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jAf8AAAAASUVORK5CYII="
                ))
                article.write_text(original + '\n{{< docimage "files/pixel.png" "Test image" >}}\n', encoding="utf-8")
                base = "https://docs.example.com/manual/"
                publish(base, source)
                built = source / "public" / "field-guide" / "v2" / "start" / "first-page" / "index.html"
                published = built.read_bytes()
                self.assertIn(b'src="/manual/files/pixel.png" alt="Test image"', published)
                article.write_text(original.replace("#essentials", "#missing"), encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "missing anchor"):
                    publish(base, source)
                self.assertEqual(built.read_bytes(), published)
                article.write_text(original.replace("/reference/checklist", "/reference/absent"), encoding="utf-8")
                with self.assertRaises(subprocess.CalledProcessError):
                    publish(base, source)
                self.assertEqual(built.read_bytes(), published)
                self.assertFalse((source / ".publish.lock").exists())
                article.write_text(original, encoding="utf-8")
                image.unlink()
                publish(base, source)
                self.assertFalse((source / "public" / "files" / "pixel.png").exists())

    def test_additional_content_mount(self):
        with tempfile.TemporaryDirectory() as temporary:
            source = Path(temporary)
            copy_site(source)
            imported = source / "checked-out-docs"
            imported.mkdir()
            (imported / "_index.adoc").write_text("---\ntitle: Imported module\n---\n", encoding="utf-8")
            (imported / "topic.adoc").write_text(
                '---\ntitle: Imported topic\n---\n'
                '{{< doclink "/equipment/v1/reference/checklist#essentials" "Equipment" >}}\n',
                encoding="utf-8",
            )
            with (source / "hugo.toml").open("a", encoding="utf-8") as config:
                config.write(
                    '\n[[module.mounts]]\nsource = "content"\ntarget = "content"\n'
                    '\n[[module.mounts]]\nsource = "checked-out-docs"\n'
                    'target = "content/field-guide/v2/imported"\n'
                    '[params]\neditBaseURL = "https://example.net/edit/main/content"\n'
                )
            with patch.dict(os.environ, {"PATH": str(ROOT / ".tools") + os.pathsep + os.environ["PATH"]}):
                output = source / "rendered"
                build(output, "https://example.org/", source)
            imported_page = output / "field-guide/v2/imported/topic/index.html"
            self.assertIn("Imported module", imported_page.read_text(encoding="utf-8"))
            local_page = output / "field-guide/v2/start/first-page/index.html"
            self.assertIn('href="https://example.net/edit/main/content/field-guide/v2/start/first-page.adoc"',
                          local_page.read_text(encoding="utf-8"))

    def test_shortcodes_cross_section_nav_and_packaging(self):
        with tempfile.TemporaryDirectory() as temporary:
            temp = Path(temporary)
            source = temp / "site"
            copy_site(source)
            extra = source / "content" / "field-guide" / "v2" / "start" / "tabbed.adoc"
            extra.write_text(
                '---\ntitle: Tabbed guide\nweight: 25\n---\n\n'
                '{{< doclink "visit-checklist.adoc" "Same module" >}} · '
                '{{< doclink "start:first-page.adoc#prepare" "Module shorthand" >}} · '
                '{{< doclink "v1@start:first-page.adoc" "Version shorthand" >}}\n\n'
                '{{< docimage "files/route-map.png" "Route diagram" "Trail figure caption" >}}\n\n'
                '{{< tabs "shell" >}}\n'
                '{{< tab "PowerShell" >}}\nRun `Get-ChildItem`.\n{{< /tab >}}\n'
                '{{< tab "Bash" >}}\nRun `ls`.\n{{< /tab >}}\n'
                '{{< /tabs >}}\n',
                encoding="utf-8",
            )
            with patch.dict(os.environ, {"PATH": str(ROOT / ".tools") + os.pathsep + os.environ["PATH"]}):
                rendered = temp / "rendered"
                build(rendered, "https://example.org/", source)
                tabbed_html = (rendered / "field-guide/v2/start/tabbed/index.html").read_text(encoding="utf-8")
                self.assertIn('href="/field-guide/v2/start/visit-checklist/"', tabbed_html)
                self.assertIn('href="/field-guide/v2/start/first-page/#prepare"', tabbed_html)
                self.assertIn('href="/field-guide/v1/start/first-page/"', tabbed_html)
                self.assertIn('<figcaption>Trail figure caption</figcaption>', tabbed_html)
                self.assertIn('role="tablist"', tabbed_html)
                self.assertIn('role="tabpanel"', tabbed_html)
                weather_html = (rendered / "field-guide/v2/start/observations/weather/index.html").read_text(encoding="utf-8")
                self.assertIn('rel="prev" href="/field-guide/v2/start/observations/"', weather_html)

                packages_dir = temp / "packages"
                packages_dir.mkdir()
                theme, starter = make_packages(packages_dir, None)
                theme_out = temp / "theme-out"
                build(theme_out, "https://example.com/", theme / "exampleSite")
                self.assertTrue((theme_out / "search/index.html").is_file())
                starter_out = temp / "starter-out"
                build(starter_out, "https://example.org/docs/", starter)
                self.assertTrue((starter_out / "index.json").is_file())

    def test_new_page_scaffolds_missing_sections_and_builds(self):
        with tempfile.TemporaryDirectory() as temporary:
            source = Path(temporary)
            copy_site(source)
            created = new_page("field-guide/v2/tips/packing-list", "Packing list", weight=30, source=source)
            self.assertTrue(created.is_file())
            self.assertTrue((source / "content/field-guide/v2/tips/_index.adoc").is_file())
            with self.assertRaises(ValueError):
                new_page("field-guide/v2/Tips/BadName", "Invalid", source=source)
            with patch.dict(os.environ, {"PATH": str(ROOT / ".tools") + os.pathsep + os.environ["PATH"]}):
                doctor(source)
                comp = new_component("api-ref", "API Reference", source=source)
                self.assertTrue((comp / "v1" / "overview" / "getting-started.adoc").is_file())
                ver = new_version("api-ref", "v2", title="Version 2", from_version="v1",
                                  notice="Older release.", source=source)
                self.assertTrue((ver / "overview" / "getting-started.adoc").is_file())
                output = source / "out"
                build(output, "https://example.org/", source)
                html = (output / "field-guide/v2/tips/packing-list/index.html").read_text(encoding="utf-8")
                self.assertIn("<h1>Packing list</h1>", html)
                v1_html = (output / "api-ref/v1/overview/getting-started/index.html").read_text(encoding="utf-8")
                self.assertIn("Older release.", v1_html)


if __name__ == "__main__":
    unittest.main()

