# Build and publish the documentation

Modular AsciiDoc and Markdown documentation powered by Hugo and Asciidoctor.js (`@asciidoctor/core`), with zero Ruby or Python required for authoring and publishing.

## Start a new site anywhere (Node.js 20+)

Install from npm or directly from GitHub (works even if an npm release is removed):

```bash
# From npm
npx docs-cli init my-docs

# Direct from GitHub
npx github:adarshbm32/Hugo-Antora-Asciidoc-Proj init my-docs
```

Then preview your site:

```bash
cd my-docs
npm install
npx docs-cli preview
```

Pinned Hugo `0.155.3` downloads and verifies automatically on first run (Windows/Linux; on macOS run `brew install hugo` if `hugo` is missing).

## Run directly in this repository

```bash
npm install
npm run setup
npm run doctor
npm run preview
```

Open `http://localhost:1313/` and browse **Setup & Authoring**, **Field Guide**, or **Equipment**. Editing `.adoc`, `nav.adoc`, `component.yml`, or `site.yml` reloads the browser automatically.

- **Editors:** Includes `.asciidoctorconfig` and `.idea/runConfigurations/` for IntelliJ IDEA AsciiDoc plugin live preview, plus portable `../images` / `../partials` paths for AsciidocFX.
- **Diagrams & math:** Integrated offline support for Mermaid, Graphviz (`@viz-js/viz`), Nomnoml, WaveDrom, Chart.js, KaTeX (`[stem]`), `:emoji:`, and `[tabs]`.
- **Windows menu:** Double-click `Start Docs.cmd` (or run `.\tools\setup.ps1` if using Python tools).
- **Scaffolding commands:**
  - `npx docs-cli new field-guide/v2/start/choose-a-route "Choose a route"`
  - `npx docs-cli new-component api-guide "API Guide"`
  - `npx docs-cli new-version field-guide v3 --from-version v2`

[Organize versions, nav.adoc, native blocks, and shared attributes](docs/authoring.md).

## Publish the site

- **Automatic GitHub Pages deployment:** Push to `main` and enable GitHub Pages (**Settings → Pages → GitHub Actions**). `.github/workflows/deploy.yml` installs Node dependencies + Hugo, validates links/anchors, and deploys `_site/`.
- **Manual static hosting:**
  1. Edit `site.yml` and set `site.url` to your live URL (keep the trailing `/`).
  2. Run `npm run check` until all links, anchors, assets, and search destinations pass.
  3. Run `npm run build` (writes `public/` atomically only after checks pass) and upload `public/`.

Quick search (`Ctrl+K` or `/`), full search (`Alt+Shift+K`), reading view (`R`), previous/next page (`[` / `]`), shortcuts dialog (`?`), light/dark/auto theme, heading anchor copy, and image zoom/collapse work out of the box offline.

[Design, sources, and license notes](docs/architecture.md) · [Navigation, images, and search review](docs/design-review.md) · [Editorial references and review](docs/editorial.md) · [Verification and test commands](docs/verification.md)
