# Architecture and upstream sources

The project folder was empty at the start of the work, including hidden entries. Git found no repository at that path. The initial implementation is a standalone Hugo project.

## How the site is assembled

Hugo discovers sections and pages under `content/`. The folder path provides the component, version, and module. Branch bundles created by `_index.adoc` provide section titles and weights. A recursive template renders the section tree with native disclosure controls and expands the branch containing the current page. Hugo's page ancestry supplies breadcrumbs.

Hugo invokes Asciidoctor in server mode. Asciidoctor renders the body and generates heading anchors and an outline. Hugo exposes the outline to the layout. Cross-references resolve through Hugo's page catalog, leaving the URL prefix to Hugo. The version switcher looks for the same content path under another version and falls back to that version's landing page.

Hugo writes a JSON search index with page titles, outlines, text, and component names. Search loads the index when readers enter a query. It ranks titles and headings above body text, highlights matching text, and offers direct heading links. If a query has no exact matches, search checks for one-character spelling differences in titles and headings. The site uses browser-native controls and runs without an external search service.

The build checks local links, assets, HTML fragment targets, duplicate IDs, and generated search destinations. Publication builds into a fresh folder and replaces `public/` after the checks pass. External URLs are outside the build check.

Hugo can mount additional checked-out folders into the local content tree. The publishing team controls the checkouts and their revisions. The implementation uses explicit version paths and Hugo configuration. Links accept absolute content paths and fully specified page coordinates in the `doclink` shortcode.

## Antora feature coverage

| Capability | Hugo implementation |
| --- | --- |
| Components, releases, and modules | Folder-backed pages and sections, release notices, version badges, version links, multilevel header menus, and expandable navigation |
| Page navigation | Breadcrumbs, current-page highlighting, bulk expand/collapse, a sticky outline on wide screens, cross-section previous/next links, and optional edit links |
| AsciiDoc resource families | Pages, shared includes and examples, downloadable files, shared images with expand/collapse and zoom controls, content tabs, callouts, and collapsible blocks |
| Linking and URL changes | Explicit and shorthand page coordinates, section links, heading anchors, and Hugo aliases |
| Content from several sources | Hugo mounts for folders already checked out at the desired revisions |
| Search | Quick search command palette and dedicated search page with static full-text index, component/version filtering, fuzzy recovery, and heading jump links |

Antora-specific playbooks, automated Git ref collection, extension APIs, UI bundles, implicit resource-ID resolution, and automatic latest-version routing remain outside the implementation.

The interface uses an original three-column layout, project-owned CSS, and native controls. Microsoft Learn informed the arrangement of article tools and the page outline. Antora's Default UI informed the expandable documentation tree, active-page indicator, and version navigation. The project ships its own styles, markup, and symbols. [Microsoft Learn article](https://learn.microsoft.com/en-us/dotnet/core/introduction) · [Antora Default UI documentation](https://docs.antora.org/antora-ui-default/) · [Antora navigation source](https://gitlab.com/antora/antora-ui-default/-/raw/master/src/partials/nav-tree.hbs)

## Upstream design and licensing

| Upstream | What informed this project | License source |
| --- | --- | --- |
| Antora | Component/version/module coordinates, resource resolution, and a separate navigation stage. The source review covered the content catalog, site generator, and navigation builder at revision `10bd812`. [Resource IDs](https://docs.antora.org/antora/latest/page/resource-id/) · [Navigation configuration](https://docs.antora.org/antora/latest/component-navigation/) · [Source](https://gitlab.com/antora/antora/-/tree/10bd812/packages) | [MPL 2.0](https://gitlab.com/antora/antora/-/blob/main/LICENSE) |
| Antora Default UI | Nested navigation and a current-page indicator. The Hugo templates use browser disclosure controls, Hugo page objects, and local styles. [Navigation template](https://gitlab.com/antora/antora-ui-default/-/raw/master/src/partials/nav-tree.hbs) | [MPL 2.0](https://gitlab.com/antora/antora-ui-default/-/blob/master/LICENSE) |
| AsciiDoc and Asciidoctor | AsciiDoc headings, anchors, and includes. The Asciidoctor HTML converter provided a reference for generated section and outline markup. [AsciiDoc language documentation](https://docs.asciidoctor.org/asciidoc/latest/) · [Asciidoctor HTML converter](https://github.com/asciidoctor/asciidoctor/blob/main/lib/asciidoctor/converter/html5.rb) | [Asciidoctor MIT license](https://github.com/asciidoctor/asciidoctor/blob/main/LICENSE) · [Archived AsciiDoc documentation CC BY 4.0 notice](https://github.com/asciidoctor/asciidoc-docs#copyright-and-license) |
| Hugo | Native page sections, templates, AsciiDoc rendering, and outline integration. [Markup configuration](https://gohugo.io/configuration/markup/#asciidoc) · [AsciiDoc bridge source](https://github.com/gohugoio/hugo/blob/v0.155.3/markup/asciidocext/convert.go) | [Apache 2.0](https://github.com/gohugoio/hugo/blob/v0.155.3/LICENSE) |

The project contains original templates, styles, scripts, and sample content licensed under the [MIT License](../LICENSE). The setup script verifies upstream checksums for externally installed Hugo and Asciidoctor. Their licenses remain with those tools. The [Eclipse AsciiDoc Language repository uses EPL 2.0](https://gitlab.eclipse.org/eclipse/asciidoc-lang/asciidoc-lang/-/blob/main/LICENSE). The optional browser tests install [Playwright under Apache 2.0](https://github.com/microsoft/playwright/blob/main/LICENSE) and [axe-core under MPL 2.0](https://github.com/dequelabs/axe-core/blob/develop/LICENSE). The published site contains neither test dependency.

