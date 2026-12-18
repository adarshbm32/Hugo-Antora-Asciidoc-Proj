# Organize and link documentation

## Create components, versions, modules, and pages

Scaffold new documentation quickly with `tools/site.py`:

```text
python tools/site.py new-component api-guide "API Guide"
python tools/site.py new-version field-guide v3 --from-version v2 --notice "Viewing Version 2."
python tools/site.py new field-guide/v2/start/choose-a-route "Choose a route"
```

Or manage component folders manually: each component version has a `component.yml` file, and modules live under `modules/<module>/`:

```text
content/
  field-guide/
    v2/
      component.yml                    component & version metadata + nav list
      modules/
        start/
          .asciidoctorconfig           IDE preview attributes (IntelliJ IDEA)
          nav.adoc                     sidebar tree & reading order
          images/                      module images (image::name.png[])
          attachments/                 module downloads (xref:attachment$...)
          partials/                    module snippets (include::partial$...)
          examples/                    module code samples (include::example$...)
          pages/
            first-page.adoc            plain AsciiDoc starting with = Title
```

Put `= Page Title` and optional `:page-description:` at the top of each `.adoc` page—no YAML front matter or `weight` needed. Control navigation order and nesting (`*`, `**`, `***`) directly in `nav.adoc`.

To add a version, copy the previous version folder, update the title and weight in its `_index.adoc`, and revise the pages that changed. Keep matching module and page paths when you want the version switcher to open the equivalent page. If the equivalent page is missing, the version link opens that version's overview. Review explicit cross-references after copying a version because they keep their original targets.

## Link to a page or heading

Use the path inside `content/` without the file extension. Add `#` and an anchor to link to a specific heading.

```asciidoc
See the {{< doclink "/equipment/v1/reference/checklist#essentials" "equipment checklist" >}}.
```

Set an explicit anchor above any heading that other pages link to. Keep the anchor stable if the heading changes.

```asciidoc
[[essentials]]
== Essentials
```

For another section on the same page, use AsciiDoc's `xref:essentials[Essentials]`. Use descriptive link text so readers can tell where a link leads.

You can write native `xref:` links directly in AsciiDoc (or use the `doclink` shortcode):

- Full coordinate: `xref:v1@equipment:reference:checklist.adoc#essentials[equipment checklist]`
- Same-component version coordinate: `xref:v1@start:first-page.adoc[Version 1 start]`
- Same-version module coordinate: `xref:start:first-page.adoc#prepare[Prepare]`
- Same-module page coordinate: `xref:visit-checklist.adoc[]` (auto-fills target page title when brackets are empty)
- Equivalent shortcodes: `{{< doclink "v1@equipment:reference:checklist.adoc#essentials" "equipment checklist" >}}`, `{{< doclink "visit-checklist.adoc" "Visit checklist" >}}`

When you move a page that readers may have bookmarked, add the old URL to the page's Hugo `aliases` front matter.

## Add release notices, badges, and site options

To show a notice throughout a release, set `release_notice:` in the version folder's `component.yml`. See the Version 1 Field Guide for an example. You can also set:

- `display_version`: Custom version label in navigation and version pills.
- `prerelease: true` or `version_status: Latest`: Badge shown on the active version pill.

In `site.yml`, optional `site:` keys let you customize the shell without editing templates:

- `tagline`: Short description shown in the footer.
- `copyright`: Notice shown at the bottom of the footer.
- `edit_url`: Repository content URL for **Edit** / **Edit this page** links on article pages.
- `feedback`: Set to `false` to hide the **Was this page helpful?** bar.

## Native blocks, macros, badges, cards, and shared attributes

Write rich components in pure AsciiDoc without shortcodes:

- **Shared attributes:** Define `asciidoc.attributes` in `site.yml` or `component.yml` and substitute `{key}` across pages. Built-in page attributes (`{page-component-title}`, `{page-component-version}`, `{page-component-display-version}`, `{page-module}`, `{page-relative-src-path}`) work automatically.
- **Content tabs:** Wrap a definition list inside `[tabs]` (or `[tabs,group="os"]` / `[tabs,sync-id="os"]`) and `====` delimiters; tab choices sync across pages.
- **Card grids:** Wrap `xref:page.adoc[Title]:: Summary` items inside `[cards]` and `====` delimiters.
- **Diagrams & math:** `[mermaid]`, `[graphviz]` / `[dot]`, `[nomnoml]`, `[wavedrom]`, `[chart]`, and `[stem]` / `stem:[...]` render offline from `static/vendor/` with zoom, collapse, copy source, and dark/light auto-theming.
- **Badges, API endpoints, emojis, steps & trees:** `` `+badge:Stable[success]+` ``, `` `+http:GET[/v1/visits]+` ``, `:rocket:` offline emoji, `abbr:CLI[Command Line Interface]`, `[source,yaml,highlight="2..3"]`, `[.steps]` on ordered lists, `[tree]` literal blocks, `[qanda]` FAQs, `[horizontal]` flag lists, `kbd:[Ctrl+K]`, `btn:[Save]`, `menu:File[Save]`.
- **Dual `.adoc` & `.md` + Drafts:** Plain `.md` files (`# Title`) inside `modules/<mod>/pages/` work alongside `.adoc` files, and `:page-draft: true` hides draft pages from production builds while showing them in `preview`.
- **Zero-boilerplate nav fallback:** Modules without `nav.adoc` (or components omitting `nav:` in `component.yml`) auto-register in the sidebar cleanly.
- **Callouts & collapsible blocks:** Start a paragraph with `NOTE:`, `TIP:`, `IMPORTANT:`, `WARNING:`, or `CAUTION:`, add `<1>` markers inside code blocks, or put `[%collapsible]` above `====`.
- **Sliced includes:** Pass `tag=name` or `lines=1..5` to `include::partial$file.adoc[tag=...]` and `include::example$file.txt[lines=...]`, or use `../partials/...` / `{partialsdir}/...` for IntelliJ IDEA & AsciidocFX preview compatibility.
- **Start page:** Set `start_page: module:page.adoc` in `component.yml` to add a start CTA button on that version's overview page.

## Reuse text and files

- Put reusable AsciiDoc text in `snippets/` and insert it with `include::partial$visit.adoc[]` (or `include::snippets/visit.adoc[]`).
- Put reusable source examples in `examples/`. Use `include::example$visit-notes.txt[]` (or `include::examples/visit-notes.txt[]`) inside an AsciiDoc listing block (`[source,toml]` or `----`) to display a syntax-highlighted example with language badge, line wrap, and copy controls. Include paths resolve relative to the project folder. Keep Hugo shortcodes in page files because Asciidoctor reads includes after Hugo processes page shortcodes.
- Put downloads and images in `static/files/`. In a page, use `xref:attachment$visit-notes.txt[Download the visit notes template]` or `{{< filelink "files/visit-notes.txt" "Download the visit notes template" >}}` to link a download.
- Use `image::route-map.png[Route from the gate to the river,title="Optional caption"]` or `{{< docimage "files/route-map.png" "Route from the gate to the river" >}}` to display an image in `static/files/`. Supply concise alternative text describing the image, or an empty string for decorative images.

Files in `static/files/` are public. Put only files you intend to publish there.

In articles, readers can enlarge images with alternative text in a zoomable preview dialog or collapse and expand them inline. An image that already links to another destination keeps its original link.

## Include documentation from another checkout

Use a Hugo content mount when another repository already has the AsciiDoc pages you want to include. Check it out next to your publishing files or into a project subfolder. Keep its revision fixed in your publishing process so the same inputs produce the same site.

For example, with a checkout in `checked-out-docs/`, append it to `site.yml` under `content.sources`:

```yaml
content:
  sources:
    - path: content
    - path: checked-out-docs
      mount: content/field-guide/v2/imported
```

Keep `component.yml` (or `_index.adoc`) in the mounted folder, then run `npx docs-cli check`.
