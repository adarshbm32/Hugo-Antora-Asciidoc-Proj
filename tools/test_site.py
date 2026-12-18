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
    for cfg in ("site.yml", "hugo.toml"):
        if (ROOT / cfg).is_file():
            shutil.copyfile(ROOT / cfg, destination / cfg)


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
                article = source / "content/field-guide/v2/modules/start/pages/first-page.adoc"
                original = article.read_text(encoding="utf-8")
                image = source / "static" / "files" / "pixel.png"
                image.write_bytes(b64decode(
                    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jAf8AAAAASUVORK5CYII="
                ))
                article.write_text(original + '\nimage::pixel.png[Test image]\n', encoding="utf-8")
                base = "https://docs.example.com/manual/"
                publish(base, source)
                built = source / "public" / "field-guide" / "v2" / "start" / "first-page" / "index.html"
                published = built.read_bytes()
                self.assertIn(b'src="/manual/files/pixel.png" alt="Test image"', published)
                article.write_text(original.replace("#essentials", "#missing"), encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "missing anchor"):
                    publish(base, source)
                self.assertEqual(built.read_bytes(), published)
                article.write_text(original.replace("checklist.adoc", "absent.adoc"), encoding="utf-8")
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
                '= Imported topic\n\n'
                'See xref:v1@equipment:reference:checklist.adoc#essentials[Equipment].\n',
                encoding="utf-8",
            )
            site_yml = (source / "site.yml").read_text(encoding="utf-8")
            site_yml = site_yml.replace(
                "site:\n",
                "site:\n  edit_url: https://example.net/edit/main/content\n",
            ) + (
                "\n    - path: checked-out-docs\n"
                "      mount: content/field-guide/v2/imported\n"
            )
            (source / "site.yml").write_text(site_yml, encoding="utf-8")
            with patch.dict(os.environ, {"PATH": str(ROOT / ".tools") + os.pathsep + os.environ["PATH"]}):
                output = source / "rendered"
                build(output, "https://example.org/", source)
            imported_page = output / "field-guide/v2/imported/topic/index.html"
            self.assertIn("Imported module", imported_page.read_text(encoding="utf-8"))
            local_page = output / "field-guide/v2/start/first-page/index.html"
            self.assertIn(
                'href="https://example.net/edit/main/content/field-guide/v2/modules/start/pages/first-page.adoc"',
                local_page.read_text(encoding="utf-8"),
            )

    def test_shortcodes_cross_section_nav_and_packaging(self):
        with tempfile.TemporaryDirectory() as temporary:
            temp = Path(temporary)
            source = temp / "site"
            copy_site(source)
            mod = source / "content/field-guide/v2/modules/start"
            (mod / "partials").mkdir(exist_ok=True)
            (mod / "partials" / "mod-tip.adoc").write_text("Module partial works cleanly.\n", encoding="utf-8")
            (mod / "images").mkdir(exist_ok=True)
            (mod / "images" / "badge.png").write_bytes(b64decode(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jAf8AAAAASUVORK5CYII="
            ))
            extra = mod / "pages" / "tabbed.adoc"
            extra.write_text(
                '= Tabbed guide\n\n'
                'include::partial$mod-tip.adoc[]\n\n'
                '{{< doclink "visit-checklist.adoc" "Same module" >}} · '
                '{{< doclink "start:first-page.adoc#prepare" "Module shorthand" >}} · '
                '{{< doclink "v1@start:first-page.adoc" "Version shorthand" >}} · '
                'xref:v1@equipment:reference:checklist.adoc#essentials[Antora cross] · '
                'xref:visit-checklist.adoc[] · '
                'xref:attachment$visit-notes.txt[Antora download]\n\n'
                'image::badge.png[Module image,title="Module figure caption"]\n\n'
                '{{< docimage "files/route-map.png" "Route diagram" "Trail figure caption" >}}\n\n'
                '[source,text]\n----\ninclude::example$visit-notes.txt[]\n----\n\n'
                '{{< tabs "shell" >}}\n'
                '{{< tab "PowerShell" >}}\nRun `Get-ChildItem`.\n{{< /tab >}}\n'
                '{{< tab "Bash" >}}\nRun `ls`.\n{{< /tab >}}\n'
                '{{< /tabs >}}\n',
                encoding="utf-8",
            )
            nav_file = mod / "nav.adoc"
            nav_file.write_text(nav_file.read_text(encoding="utf-8") + "* xref:tabbed.adoc[]\n", encoding="utf-8")
            with patch.dict(os.environ, {"PATH": str(ROOT / ".tools") + os.pathsep + os.environ["PATH"]}):
                rendered = temp / "rendered"
                build(rendered, "https://example.org/", source)
                tabbed_html = (rendered / "field-guide/v2/start/tabbed/index.html").read_text(encoding="utf-8")
                self.assertIn('href="/field-guide/v2/start/visit-checklist/"', tabbed_html)
                self.assertIn('href="/field-guide/v2/start/first-page/#prepare"', tabbed_html)
                self.assertIn('href="/field-guide/v1/start/first-page/"', tabbed_html)
                self.assertIn('href="/equipment/v1/reference/checklist/#essentials">Antora cross</a>', tabbed_html)
                self.assertIn('href="/field-guide/v2/start/visit-checklist/">Field visit checklist</a>', tabbed_html)
                self.assertIn('class="file-download" href="/files/visit-notes.txt" download', tabbed_html)
                self.assertIn('src="/files/field-guide/v2/start/badge.png" alt="Module image"', tabbed_html)
                self.assertIn('<div class="title">Module figure caption</div>', tabbed_html)
                self.assertIn('Module partial works cleanly.', tabbed_html)
                self.assertIn('Riverside trail', tabbed_html)
                self.assertIn('<figcaption>Trail figure caption</figcaption>', tabbed_html)
                self.assertIn('role="tablist"', tabbed_html)
                self.assertIn('role="tabpanel"', tabbed_html)
                weather_html = (rendered / "field-guide/v2/start/observations/weather/index.html").read_text(encoding="utf-8")
                self.assertIn('rel="prev" href="/field-guide/v2/start/observations/"', weather_html)

                packages_dir = temp / "packages"
                packages_dir.mkdir()
                theme, starter = make_packages(packages_dir, None)
                theme_out = temp / "theme-out"
                hugo_exe = shutil.which("hugo", path=str(ROOT / ".tools") + os.pathsep + os.environ["PATH"])
                subprocess.run(
                    [hugo_exe, "build", "--panicOnWarning", "--baseURL", "https://example.com/", "--destination", str(theme_out)],
                    cwd=theme / "exampleSite", check=True,
                )
                self.assertEqual(check(theme_out, "https://example.com/"), [])
                self.assertTrue((theme_out / "search/index.html").is_file())
                starter_out = temp / "starter-out"
                build(starter_out, "https://example.org/docs/", starter)
                self.assertTrue((starter_out / "index.json").is_file())

    def test_new_page_scaffolds_missing_sections_and_builds(self):
        with tempfile.TemporaryDirectory() as temporary:
            source = Path(temporary)
            copy_site(source)
            created = new_page("field-guide/v2/tips/packing-list", "Packing list", source=source)
            self.assertTrue(created.is_file())
            self.assertTrue((source / "content/field-guide/v2/modules/tips/nav.adoc").is_file())
            with self.assertRaises(ValueError):
                new_page("field-guide/v2/Tips/BadName", "Invalid", source=source)
            with patch.dict(os.environ, {"PATH": str(ROOT / ".tools") + os.pathsep + os.environ["PATH"]}):
                doctor(source)
                comp = new_component("api-ref", "API Reference", source=source)
                self.assertTrue((comp / "v1/modules/overview/pages/getting-started.adoc").is_file())
                ver = new_version("api-ref", "v2", title="Version 2", from_version="v1",
                                  notice="Older release.", source=source)
                self.assertTrue((ver / "modules/overview/pages/getting-started.adoc").is_file())
                output = source / "out"
                build(output, "https://example.org/", source)
                html = (output / "field-guide/v2/tips/packing-list/index.html").read_text(encoding="utf-8")
                self.assertIn("<h1>Packing list</h1>", html)
                v1_html = (output / "api-ref/v1/overview/getting-started/index.html").read_text(encoding="utf-8")
                self.assertIn("Older release.", v1_html)

    def test_node_cli_native_authoring_and_decoupled_init(self):
        with tempfile.TemporaryDirectory() as temporary:
            temp = Path(temporary)
            # 1. Verify fresh decoupled `init` site works with zero layouts/static in user dir
            fresh = temp / "user-docs"
            cli = str(ROOT / "bin" / "cli.mjs")
            env = {**os.environ, "PATH": str(ROOT / ".tools") + os.pathsep + os.environ["PATH"]}
            subprocess.run(["node", cli, "init", str(fresh)], check=True, env=env, capture_output=True)
            self.assertTrue((fresh / "package.json").is_file())
            self.assertTrue((fresh / "site.yml").is_file())
            self.assertFalse((fresh / "layouts").exists())
            self.assertTrue((fresh / ".asciidoctorconfig").is_file())
            self.assertTrue((fresh / "content/docs/v1/component.yml").is_file())
            subprocess.run(["node", cli, "new", "docs/v1/start/rich", "Rich Guide"], cwd=fresh, check=True, env=env)
            (fresh / "content/docs/v1/component.yml").write_text(
                'name: docs\ntitle: Documentation\nversion: "1"\ndisplay_version: Version 1\n'
                'start_page: start:welcome.adoc\n'
                'asciidoc:\n  attributes:\n    kit-name: Field Kit\n'
                'nav:\n  - modules/start/nav.adoc\n',
                encoding="utf-8",
            )
            mod = fresh / "content/docs/v1/modules/start"
            (mod / "partials").mkdir(exist_ok=True)
            (mod / "partials/slice.adoc").write_text(
                "// tag::intro[]\nTagged partial line.\n// end::intro[]\nIgnored tail.\n",
                encoding="utf-8",
            )
            (mod / "pages/rich.adoc").write_text(
                '= Rich Guide\n\n'
                'Component: {page-component-title} ({kit-name}) · badge:Stable[success] · :rocket:\n\n'
                'Endpoint: http:GET[/v1/visits] · abbr:CLI[Command Line]\n\n'
                'include::partial$slice.adoc[tag=intro]\n\n'
                '[.steps]\n. First step\n. Second step\n\n'
                '[tabs,group="os"]\n====\nWin::\n+\nRun `setup`.\n\nMac::\n+\nRun `preview`.\n====\n\n'
                '[cards]\n====\nxref:welcome.adoc[Welcome]:: Start page.\n====\n\n'
                '[tree]\n....\nsite.yml\ncontent/\n....\n\n'
                '[mermaid]\n....\nflowchart LR\n  A --> B\n....\n\n'
                '[graphviz]\n....\ndigraph G { A -> B }\n....\n',
                encoding="utf-8",
            )
            # Also verify auto-nav fallback, Markdown (.md), and :page-draft: exclusion
            auto_mod = fresh / "content/docs/v1/modules/notes/pages"
            auto_mod.mkdir(parents=True)
            (auto_mod / "changelog.md").write_text(
                "# Release Notes\n\nAdded [Welcome](start:welcome.adoc) note.\n",
                encoding="utf-8",
            )
            (auto_mod / "wip.adoc").write_text("= Draft Note\n:page-draft: true\n\nSecret.\n", encoding="utf-8")
            subprocess.run(["node", cli, "doctor"], cwd=fresh, check=True, env=env, capture_output=True)
            subprocess.run(["node", cli, "check"], cwd=fresh, check=True, env=env, capture_output=True)
            out = fresh / "public"
            (fresh / "site.yml").write_text(
                (fresh / "site.yml").read_text(encoding="utf-8").replace("https://example.org/", "https://docs.example.com/"),
                encoding="utf-8",
            )
            subprocess.run(["node", cli, "build"], cwd=fresh, check=True, env=env, capture_output=True)
            rich_html = (out / "docs/v1/start/rich/index.html").read_text(encoding="utf-8")
            for expected in (
                "Component: Documentation (Field Kit)",
                '<span class="doc-badge doc-badge-success">Stable</span>',
                'class="doc-emoji"',
                '<abbr title="Command Line">CLI</abbr>',
                'class="http-endpoint http-get"',
                "Tagged partial line.",
                'class="olist arabic steps"',
                'class="doc-tree"',
                'data-tab-group="os"',
                '<div class="doc-card-grid">',
                '<div class="mermaid">flowchart LR',
                'data-diagram="graphviz"',
                'Release Notes',
            ):
                self.assertIn(expected, rich_html)
            self.assertNotIn("Ignored tail.", rich_html)
            self.assertTrue((out / "docs/v1/notes/changelog/index.html").is_file())
            self.assertFalse((out / "docs/v1/notes/wip/index.html").exists())
            ver_html = (out / "docs/v1/index.html").read_text(encoding="utf-8")
            self.assertIn("Start with Welcome", ver_html)

    def test_dita_reuse_profiling_reltable_and_ditaval(self):
        with tempfile.TemporaryDirectory() as temporary:
            site = Path(temporary) / "dita-docs"
            cli = str(ROOT / "bin" / "cli.mjs")
            env = {**os.environ, "PATH": str(ROOT / ".tools") + os.pathsep + os.environ["PATH"]}
            subprocess.run(["node", cli, "init", str(site)], check=True, env=env, capture_output=True)
            (site / "filter.ditaval").write_text(
                '<val><prop att="audience" val="internal" action="exclude"/>'
                '<prop att="edition" val="enterprise" action="flag"/></val>\n',
                encoding="utf-8",
            )
            (site / "site.yml").write_text(
                "site:\n  title: DITA Test\n  url: https://docs.example.com/\n"
                "ditaval: filter.ditaval\n"
                "keys:\n  target-task: start:task-page.adoc\n  cli-ver: v2.5\n"
                "glossary:\n  keyref:\n    term: keyref\n    definition: Indirect map key lookup.\n"
                "content:\n  sources:\n    - path: content\n",
                encoding="utf-8",
            )
            comp = site / "content/docs/v1"
            (comp / "component.yml").write_text(
                'name: docs\ntitle: Docs\nversion: "1"\ndisplay_version: V1\n'
                "reltable:\n  - concept: start:concept-page.adoc\n    task: start:task-page.adoc\n"
                "nav:\n  - modules/start/nav.adoc\n",
                encoding="utf-8",
            )
            pages = comp / "modules/start/pages"
            (pages / "concept-page.adoc").write_text(
                "= Architecture Overview\n:page-topic-type: concept\n\n"
                "[.shortdesc]\nExplains the single-source key and transclusion model.\n\n"
                "See keyref:target-task[] on CLI keyref:cli-ver[] with term:keyref[].\n\n"
                "conref::start:task-page.adoc[tag=shared-note]\n\n"
                "[platform=linux]\nLinux-only interactive note.\n\n"
                "[audience=internal]\nSecret excluded internal paragraph.\n\n"
                "[edition=enterprise]\nEnterprise flagged block.\n",
                encoding="utf-8",
            )
            (pages / "task-page.adoc").write_text(
                "= Deploy Docs\n:page-topic-type: task\n:page-description: Step-by-step deploy guide.\n\n"
                "// tag::shared-note[]\nTranscluded line from task-page.\n// end::shared-note[]\n",
                encoding="utf-8",
            )
            (pages / "internal-only.adoc").write_text(
                "= Internal Ops\n:page-audience: internal\n\nShould not publish.\n",
                encoding="utf-8",
            )
            (comp / "modules/start/nav.adoc").write_text(
                ".Start\n* xref:concept-page.adoc[]\n* xref:task-page.adoc[]\n* xref:internal-only.adoc[]\n",
                encoding="utf-8",
            )
            subprocess.run(["node", cli, "check"], cwd=site, check=True, env=env, capture_output=True)
            subprocess.run(["node", cli, "build"], cwd=site, check=True, env=env, capture_output=True)
            out = site / "public"
            concept_html = (out / "docs/v1/start/concept-page/index.html").read_text(encoding="utf-8")
            for expected in (
                'class="topic-type-pill topic-concept"',
                'href="/docs/v1/start/task-page/"',
                "Explains the single-source key and transclusion model.",
                'class="dita-keytext" data-key="cli-ver">v2.5</span>',
                '<abbr class="dita-term" tabindex="0" title="Indirect map key lookup.">keyref</abbr>',
                "Transcluded line from task-page.",
                'data-cond-platform="linux"',
                "is-ditaval-flagged",
                "Related tasks",
                "Step-by-step deploy guide.",
            ):
                self.assertIn(expected, concept_html)
            self.assertNotIn("Secret excluded internal paragraph.", concept_html)
            self.assertFalse((out / "docs/v1/start/internal-only/index.html").exists())


if __name__ == "__main__":
    unittest.main()
