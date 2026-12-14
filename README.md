# Build and publish the documentation

## Set up your computer

Install [Ruby](https://www.ruby-lang.org/en/downloads/) and [Python](https://www.python.org/downloads/) 3.11 or later. Open a new terminal in this folder. Run `ruby --version` and `python --version` to check the installations.

### Set up on 64-bit Windows

In PowerShell, run `.\tools\setup.ps1`. The script downloads and checks the pinned Hugo and Asciidoctor versions and installs them in this project folder. If your organization restricts PowerShell scripts, use the manual setup steps.

### Set up manually

1. Install [Hugo](https://gohugo.io/installation/) 0.155.3. The standard edition works.
2. Run `gem install asciidoctor -v 2.0.26 --no-document`.
3. Run `hugo version` and `asciidoctor --version`. Each command should print a version. If Asciidoctor is missing, use `gem environment` to find the executable directory and add it to your PATH.

If your computer uses `python3` instead of `python`, use that command in the steps below.

## Preview your changes

Run `python tools/site.py preview`. Open the local address Hugo prints and choose **User Guide** for step-by-step setup, authoring, and publishing instructions directly on the site, or **Field Guide** to browse the sample docs. Save a page to refresh the preview. If you edit a shared file in `snippets/` or `examples/`, restart the preview to see the change. Press Ctrl+C to stop the preview.

## Write a page, component, or version

Create a new page, component, or version with one command:

```text
python tools/site.py new field-guide/v2/start/choose-a-route "Choose a route"
python tools/site.py new-component api-guide "API Guide"
python tools/site.py new-version field-guide v3 --from-version v2
```

Run `python tools/site.py doctor` at any time to verify your Hugo, Ruby, and Asciidoctor setup. Or add a page manually:

1. Open `content/field-guide/v2/start/first-page.adoc` in a text editor.
2. Save a copy next to it as `choose-a-route.adoc`. Use lowercase letters, numbers, and hyphens for new folder and file names.
3. Change the `title` and `weight` between the two `---` lines. Lower weights appear earlier in the same navigation group.
4. Replace the sample text. Start each main section with `==` and each subsection with `===`. The page title comes from `title`.
5. Save the file. In the preview, open **Field Guide**, **Version 2**, and **Get started**. Select your new page and check its links and headings.

[Organize versions, link pages, and share files](docs/authoring.md).

## Publish the site

- **Automatic GitHub Pages deployment:** Push to `main` and enable GitHub Pages (**Settings → Pages → GitHub Actions**). The included workflow validates links, builds with Hugo, and publishes automatically.
- **Manual static hosting:**
  1. Edit `hugo.toml` and set `baseURL` to your live website address. Include the full path if your host publishes the site under a folder, such as `https://docs.example.com/manual/`. Keep the final slash.
  2. Run `python tools/site.py check`. Fix any reported errors and repeat the command until it confirms that local links, assets, and anchors passed.
  3. Run `python tools/site.py build`. The command replaces `public/` only after the new build passes its checks.
  4. Upload the **contents** of `public/` to your static web host. Open the live address and try a documentation page, a search, a version link, and a download.

Search runs in the browser and uses published titles, headings, and page text. Press `Ctrl+K` or `/` (or select search in the header) for quick search on any page, or press `Alt+Shift+K` for the full search page with component and version filters, highlighted excerpts, and direct heading jump links. Keep the page content, `index.json`, and other generated files together when uploading.

Use **Filter by title** and the expand/collapse buttons in the left sidebar to navigate pages, or use the component menus in the header. On an article, use **In this article** to jump between headings, **Reading view** to hide the sidebars, and the light/dark/auto theme switcher in the header or footer. **Copy link** shares the current address, **Print** formats the reading area for paper or PDF, and images with alt text offer **Enlarge image** (with zoom controls) and **Collapse image** controls.

[Design, sources, and license notes](docs/architecture.md) · [Navigation, images, and search review](docs/design-review.md) · [Editorial references and review](docs/editorial.md) · [Verification and test commands](docs/verification.md)

