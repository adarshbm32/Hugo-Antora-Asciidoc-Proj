# Organize and link documentation

## Create components, versions, modules, and pages

Scaffold new documentation quickly with `tools/site.py`:

```text
python tools/site.py new-component api-guide "API Guide"
python tools/site.py new-version field-guide v3 --from-version v2 --notice "Viewing Version 2."
python tools/site.py new field-guide/v2/start/choose-a-route "Choose a route"
```

Or manage folders manually: a component is a product or area of documentation, a version groups pages for a release, and a module groups related topics within a version.

```text
content/
  field-guide/                         component
    _index.adoc
    v2/                                version
      _index.adoc
      start/                           module
        _index.adoc
        first-page.adoc
```

Copy the closest sample folder and change its name and the title in `_index.adoc`. Keep an `_index.adoc` at every level that should appear as a group in the navigation. Use the same pattern for groups within modules. The navigation follows those folders and orders siblings by `weight`, then by Hugo's default sort when weights match. Use positive weights to set an explicit order.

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

You can also use Antora-style coordinates in `doclink`:

- Full coordinate: `{{< doclink "v1@equipment:reference:checklist.adoc#essentials" "equipment checklist" >}}`
- Same-component version coordinate: `{{< doclink "v1@start:first-page.adoc" "Version 1 start" >}}`
- Same-version module coordinate: `{{< doclink "start:first-page.adoc#prepare" "Prepare" >}}`
- Same-module page coordinate: `{{< doclink "visit-checklist.adoc" "Visit checklist" >}}`

When you move a page that readers may have bookmarked, add the old URL to the page's Hugo `aliases` front matter.

## Add release notices, badges, and site options

To show a notice throughout a release, set `params.releaseNotice` in the version folder's `_index.adoc`. See the Version 1 Field Guide for an example. You can also set:

- `params.displayVersion`: Custom version label in navigation and version pills while keeping short folder URLs.
- `params.prerelease = true` or `params.versionStatus = "Latest"`: Badge shown on the active version pill.

In `hugo.toml`, optional `[params]` keys let you customize the shell without editing templates:

- `tagline`: Short description shown in the footer.
- `copyright`: Notice shown at the bottom of the footer.
- `editBaseURL`: Repository content URL for **Edit** / **Edit this page** links on article pages. For pages mounted from other repositories, check that the resulting links point where you expect before enabling this setting.
- `feedbackEnabled`: Set to `false` to hide the **Was this page helpful?** bar.

## Format callouts, tabs, badges, cards, and diagrams

- **Callouts**: Start a paragraph with `NOTE:`, `TIP:`, `IMPORTANT:`, `WARNING:`, or `CAUTION:`, or use `{{< callout type="tip" title="Custom title" >}}...{{< /callout >}}`.
- **Code callouts**: Add `<1>`, `<2>` markers inside `[source,...]` code blocks and list `<1> Explanation` lines directly below the block.
- **Collapsible blocks**: Add `[%collapsible]` above an AsciiDoc example block (`====`) so readers can expand or collapse optional details.
- **Content tabs**: Group platform or workflow variants with `{{< tabs "group-name" >}}` and `{{< tab "Label" >}}...{{< /tab >}}`:

```asciidoc
{{< tabs "shell" >}}
{{< tab "Windows" >}}
Run `.\tools\setup.ps1`.
{{< /tab >}}
{{< tab "Linux / macOS" >}}
Run `hugo server`.
{{< /tab >}}
{{< /tabs >}}
```

- **Badges, cards, and diagrams**: Use `{{< badge "Beta" "warning" >}}`, `{{< cards >}}{{< card title="..." href="..." >}}...{{< /card >}}{{< /cards >}}`, and `{{< mermaid >}}...{{< /mermaid >}}` (or `[source,mermaid]` blocks).
- **Checklists, definition lists, and UI macros**: Use `* [x]` / `* [ ]`, `Term:: Definition`, `kbd:[Ctrl+K]`, `btn:[Save]`, and `menu:File[Save]`.

## Reuse text and files

- Put reusable AsciiDoc text in `snippets/` and insert it with `include::snippets/visit.adoc[]`.
- Put reusable source examples in `examples/`. Use `include::examples/visit-notes.txt[]` inside an AsciiDoc listing block (`[source,toml]` or `----`) to display a syntax-highlighted example with language badge, line wrap, and copy controls. Include paths start at the project folder. Keep Hugo shortcodes in page files because Asciidoctor reads includes after Hugo processes page shortcodes.
- Put downloads and images in `static/files/`. In a page, use `{{< filelink "files/visit-notes.txt" "Download the visit notes template" >}}` to link a download.
- Use `{{< docimage "files/route-map.png" "Route from the gate to the river" >}}` to display an image you added at that path, or pass a third argument for a visible caption. Supply a short description of the useful information in the image. For a decorative image, use an empty string.

Files in `static/files/` are public. Put only files you intend to publish there.

In articles, readers can enlarge images with alternative text in a zoomable preview dialog or collapse and expand them inline. An image that already links to another destination keeps its original link.

## Include documentation from another checkout

Use a Hugo content mount when another repository already has the AsciiDoc pages you want to include. Check it out next to your publishing files or into a project subfolder. Keep its revision fixed in your publishing process so the same inputs produce the same site.

For example, with a checkout in `checked-out-docs/`, append these entries to `hugo.toml`:

```toml
[[module.mounts]]
source = "content"
target = "content"

[[module.mounts]]
source = "checked-out-docs"
target = "content/field-guide/v2/imported"
```

Keep `_index.adoc` at the root of the imported folder. Use the mounted path in `doclink` references. Snippet and example include paths still start at the publishing project folder. Run `python tools/site.py check` to verify the assembled site. [Hugo module mounts](https://gohugo.io/configuration/module/#mounts)
