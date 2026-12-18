# Modular AsciiDoc Docs

A Hugo theme for AsciiDoc documentation with component and version navigation, multilevel header menus, a sticky page outline, light and dark themes, syntax highlighting, print and reading views, and static full-text search.

## Start a new site

Use the **Windows starter** archive if you want sample pages and a menu for previewing, editing, and preparing your site for upload. The starter includes the theme and project configuration.

## Apply the theme to an existing site

1. Extract the theme folder into your site's `themes/` folder. The path to its metadata should be `themes/modular-asciidoc-docs/theme.toml`.
2. Open `hugo-modular-asciidoc.example.toml` inside the theme folder. Add the `theme`, `outputs.home`, `security.exec.allow`, and `markup.asciidocExt` settings to your existing configuration. Keep your current site address and title. If you already allow other tools or publish other home outputs, add the entries you need to the existing lists.
3. Optional: add `[params]` settings for `tagline`, `copyright`, `editBaseURL`, or `feedbackEnabled = false` to customize the footer and article actions.
4. In your site folder, run `hugo server`. Open the local address Hugo prints. Check the navigation, light/dark switcher, and quick search (`Ctrl+K` or `/`).

Use Hugo 0.155.3 with Asciidoctor.js 4.4.0 (`@asciidoctor/core`, or Ruby Asciidoctor 2.0.26) to match the tested releases. The theme uses Hugo's Asciidoctor integration to render pages, and the home JSON output powers browser search. The theme's navigation is organized around `content/component/version/module/`. Keep an `_index.adoc` in each folder you want to show as a navigation group. See the sample pages and authoring guide in `exampleSite/`.

Licensed under the MIT License (`LICENSE`).
