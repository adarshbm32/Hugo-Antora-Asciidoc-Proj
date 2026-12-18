# Verify the documentation site

## Interface and search checks

The updated production site was verified in installed Chrome 159 (`159.0.8154.58`) at a temporary `/manual/` subdirectory address. The browser suite audited 27 routes (including the home page, Setup & Authoring guide, component/version/module pages, nested module pages, and search) across five viewport widths (320, 390, 768, 1024, and 1440 CSS pixels).

The browser suite verifies:

- Multilevel header menus (`Field Guide`, `Equipment`, and `Browse`), keyboard navigation, skip link, and Escape focus restoration.
- Left sidebar tree expansion, `sessionStorage` branch persistence, bulk **Expand all** / **Collapse all** buttons, **Filter by title** and **Clear filter**, bottom **Explore Components & Versions** drawer, and compact mobile toggle.
- Sticky right-hand **In this article** outline on wide screens and collapsible outline panel on narrow screens, version links and fallback overviews, release notices, breadcrumbs, cross-section previous/next links, and **Reading view**.
- Article **Copy link**, **Print** (and print media hiding chrome), code block **Copy**, **Wrap**, and title bars, Prism syntax highlighting with preserved AsciiDoc `<1>` callouts, content tabs, conditional Mermaid diagram rendering, reading progress bar, **Was this page helpful?** feedback widget, **Enlarge image** modal with zoom in/out/reset, inline and bulk **Collapse images** / **Expand images** toggles, keyboard shortcuts help (`?`), and attachment downloads.
- Quick search modal (`Ctrl+K`) and dedicated search page (`Alt+Shift+K` / `/search/`): live and submitted searches, component and version filtering, word-boundary-aware highlighted excerpts, primary and secondary heading links, ranking, MiniSearch spelling recovery, Unicode and accent-insensitive matching, browser history Back restoration, pagination (**Show more results**), and no-match, unavailable-index, and JavaScript-disabled states.
- Light and dark color themes, including `axe-core` automated accessibility checks across all 16 audited routes, dark mode, and 320px/1440px responsive views.

Seven automated Python & Node CLI integration tests passed. They cover subdirectory builds, content mounts, edit links, search-index fields and anchors, failure detection and preservation of prior output, `doclink` / `xref:` shorthand coordinates, native `[tabs]` / `[cards]` / `[mermaid]` / `badge:` / sliced `include::` tags / shared `asciidoc.attributes` / `start_page`, decoupled `npx hugo-antora-docs init` sites without local templates, scaffolding (`new`, `new-component`, `new-version`, `doctor`), and clean extraction/build verification of both `dist/modular-asciidoc-docs.zip` and `dist/modular-asciidoc-starter.zip`.

## Verified results (December 14, 2026)

| Check | Result |
| --- | --- |
| Build & link validation | `node bin/cli.mjs check` / `python tools/site.py check` built 29 pages and 63 static files with Hugo 0.155.3 and Asciidoctor.js 4.4.0 (`@asciidoctor/core` on Node.js), passing all local link, asset, duplicate ID, anchor, and `index.json` destination checks. |
| Regression & integration tests | `python -m unittest discover -s tools -v` ran 7 tests and passed (`OK`), including decoupled `bin/cli.mjs init` + native AsciiDoc extensions. |
| Chrome 159.0.8154.58 (`--channel chrome`) | Audited 27 routes at `/manual/` across 320, 390, 768, 1024, and 1440 CSS pixels with zero horizontal overflow, zero unexpected console/network/HTTP errors, and zero `axe-core` violations for the selected WCAG 2.0/2.1/2.2 rules in light and dark modes. Desktop (1440px light/dark), mobile (390px), and search screenshots were visually inspected. |
| Local theme & starter packaging | Generated 1500×1000 `screenshot.png` and 900×600 `tn.png` media in `release/media/`, built `dist/modular-asciidoc-docs.zip` and `dist/modular-asciidoc-starter.zip`, extracted both archives to temporary directories, and verified clean Hugo builds and link checks for both. |

## Limitations and unverified areas

- **Windows sandbox note:** Running `.tools/hugo.exe` inside a restricted Windows AppContainer sandbox fails with `WinError 623`; running Hugo outside that sandbox (`BypassSandbox: true` or a normal user terminal) works cleanly.
- **Unverified in this session:** Playwright's bundled Firefox and WebKit engines were not installed in `ms-playwright`, so cross-browser verification in this session covered installed Chrome 159 only. Safari, physical mobile devices, screen-reader assistive technologies, large multi-thousand-page collections, and external production hosting remain unverified.
- **Pending owner decisions:** Final external domain if moving off GitHub Pages.

## Run the checks

1. Follow the [setup instructions](../README.md).
2. Run `python tools/site.py check` to build the site and check local links, files, anchors, and search destinations.
3. Run `python -m unittest discover -s tools -v` to run all regression, integration, shortcode, and packaging tests.

## Run the browser checks

Install [Node.js](https://nodejs.org/) 18 or later for these checks. The published site does not need Node.js.

1. Run `npm ci --prefix tools`.
2. Run `python -m tools.verify_browser --channel chrome` (or install Playwright browsers with `npx --prefix tools playwright install chromium firefox` and run `python -m tools.verify_browser` / `--engine firefox`).
