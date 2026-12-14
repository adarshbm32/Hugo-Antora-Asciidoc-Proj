# Design and search review

## Navigation, header, and footer

The header displays top-level component dropdown menus with expandable version and module submenus, a **Browse** directory menu, a quick search trigger, and a light/dark/auto theme toggle. A contextual sub-header displays the active component, version, and module tabs when reading documentation. The left navigation shows the full documentation tree with rotating chevron icons, **Expand all** and **Collapse all** controls, a clearable **Filter by title** box, and per-tab expansion persistence via `sessionStorage`. Active pages are highlighted and scrolled into view.

On articles, the sticky **In this article** outline aligns with the top of the article on wide screens and tracks the active heading as you scroll. On narrow screens, both the left navigation and the page outline use compact disclosure panels. **Reading view** hides both sidebars. The multi-column footer lists components, version links, keyboard shortcuts, a color theme selector, and a **Back to top** link.

These choices respond to requests for independent sidebars, expandable navigation, bulk expand/collapse controls, and less crowded search results. Material for MkDocs and Microsoft Learn provided examples of section navigation, content tabs, anchor tracking, callouts, and structured footers. [Antora sidebar issue](https://gitlab.com/antora/antora-ui-default/-/work_items/205) · [Antora expand and collapse issue](https://gitlab.com/antora/antora-ui-default/-/work_items/198) · [Antora expand/collapse merge request](https://gitlab.com/antora/antora-ui-default/-/merge_requests/58) · [Antora search clipping issue](https://gitlab.com/antora/antora-ui-default/-/work_items/245) · [Material for MkDocs navigation](https://squidfunk.github.io/mkdocs-material/setup/setting-up-navigation/)

A public Antora user discussion described sidebar branches closing between pages. The official Antora chat archive was unavailable during this review. [Antora navigation discussion](https://stackoverflow.com/questions/75671620/antora-keep-navigation-menu-expanded-while-clicking-any-of-the-items-in-the-me) · [Antora community channels](https://docs.antora.org/antora/latest/project/get-help/)

## Images and keyboard controls

Article images with alternative text provide both an **Enlarge image** button (opening a modal preview dialog with zoom in, zoom out, reset, caption display, and Escape-to-close focus restoration) and an inline **Collapse image** / **Expand image** toggle so readers can collapse large figures while reading. Linked images keep their original destinations. [Antora lightbox request](https://gitlab.com/antora/antora-ui-default/-/work_items/140) · [Material for MkDocs image guide](https://squidfunk.github.io/mkdocs-material/reference/images/) · [Material keyboard-control issue](https://github.com/squidfunk/mkdocs-material/issues/7003)

## Search and Elasticsearch free tier

Hugo generates `index.json` at build time. Search runs in two ways with zero backend dependencies:

1. **Quick search modal** (`Ctrl+K`, `/`, or clicking the header search bar on any page): live ranked results with component filtering and keyboard navigation.
2. **Dedicated search page** (`Alt+Shift+K` or `/search/`): component and version filters, word-boundary-aware highlighted excerpts, component/version badges, primary and secondary heading jump links, pagination (**Show more results**), and MiniSearch fuzzy spelling recovery when exact matches return empty.

### Can you use the free version of Elasticsearch?

Yes, with an architectural trade-off. Elastic's self-managed **Basic** tier is free for single-node or multi-node deployments and includes core BM25 full-text lexical search, highlighting, fuzzy matching, basic TLS/role security, and REST APIs ([Elastic self-managed plans](https://www.elastic.co/pricing/self-managed)). However, unlike client-side MiniSearch, a plain static site hosted on GitHub Pages, Netlify, or S3 cannot safely embed cluster credentials in browser JavaScript or expose an unauthenticated Elasticsearch cluster to the public internet.

Using free self-managed Elasticsearch with this static site requires:
- Running an Elasticsearch container/cluster and ingesting `index.json` during CI/CD builds.
- Placing a lightweight read-only search proxy (e.g., a serverless function or reverse proxy) in front of Elasticsearch to handle CORS and restrict requests to read queries against the docs index.

For most documentation sites (hundreds to a few thousand pages), the built-in static MiniSearch engine provides instant, offline-capable search with typo tolerance and zero server maintenance. Self-managed Elasticsearch becomes worthwhile only if a repository scales to tens of thousands of pages or needs centralized cross-site/semantic search.

## Third-party vendor packages

The project uses its own templates, layout, and artwork, and bundles selected MIT-licensed third-party assets locally in `static/vendor/` so the published site needs no external CDN or runtime package manager.

| Dependency | Use | License |
| --- | --- | --- |
| MiniSearch 7.2.0 | Fuzzy matching for titles and headings | [MIT](https://github.com/lucaong/minisearch/blob/master/LICENSE.txt) |
| Bootstrap Icons 1.13.2 | UI, navigation, callout, and toolbar icons | [MIT](https://github.com/twbs/icons/blob/main/LICENSE) |
| Open Props 1.7.23 | Shared size, shadow, border, easing, and z-index tokens | [MIT](https://github.com/argyleink/open-props/blob/main/LICENSE) |
| Prism 1.30.0 | Client-side syntax highlighting for code blocks | [MIT](https://github.com/PrismJS/prism/blob/master/LICENSE) |
| Mermaid 12.4.1 | Conditional client-side diagram rendering | [MIT](https://github.com/mermaid-js/mermaid/blob/develop/LICENSE) |
| Inter Variable 5.3.2 | Self-hosted variable UI and prose font | [OFL-1.1](https://github.com/rsms/inter/blob/master/LICENSE.txt) |
| JetBrains Mono Variable 5.3.1 | Self-hosted variable monospace code font | [OFL-1.1](https://github.com/JetBrains/JetBrainsMono/blob/master/LICENSE) |

The exact distributed files and their license notices are in `static/vendor/` and are included in both release packages.
