# Package the theme

## Build the local release

From the source project, run:

```text
python tools/package_theme.py dist --media path/to/release-media
```

The media folder contains `screenshot.png` at 1500×1000 and `tn.png` at 900×600. Omit `--media` when building packages for local development. The command writes the standalone theme and Windows starter ZIPs. It excludes installed tools, preview logs, and generated website files.

Test the starter by extracting it into a new folder, opening `Start Docs.cmd`, and building a site. Test the standalone theme by extracting it into the `themes` folder of a separate Hugo site and following the archive README. Check a regular documentation page, search, and a site hosted under a subdirectory.

## Publish publicly

Theme metadata, author details, repository URL, and the MIT `LICENSE` are configured in `theme.toml` and the repository root. Rebuild the packages and attach them to a GitHub release. For catalogue submission, follow the [Hugo Themes submission requirements](https://github.com/gohugoio/hugoThemes#submit-your-theme).

