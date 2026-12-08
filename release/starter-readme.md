# Start your documentation site

## Open the sample site on Windows

1. Choose **Extract All** on the ZIP file. Open the extracted **modular-asciidoc-starter** folder.
2. Install [Ruby for Windows](https://rubyinstaller.org/downloads/) and [Python 3.11 or later](https://www.python.org/downloads/windows/) if they are missing. In the Python installer, select the option to add Python to PATH.
3. Double-click **Start Docs.cmd**. The first run installs the pinned Hugo and Asciidoctor tools in this folder. Choose **Preview website** to open the sample. Keep the menu window open while you work.

If Windows prevents the setup script from running, follow the [manual setup](MANUAL.md).

## Make the site yours

1. In the menu, choose **Create a new page** to add a topic, or **Edit the sample page** to modify the starter page and see live updates in your browser.
2. Choose **Edit site settings** to change the site name. Use the `title` value in the file.
3. Open the `content` folder or see [Organize and link documentation](docs/authoring.md) to create components, versions, and modules.

## Prepare the site for upload

Choose **Build website for upload** and enter the full address of your site, including its folder if it uses one. The menu opens `public/` after the build passes its link and search checks. Upload the contents of that folder to your static website host.

Licensed under the MIT License (`LICENSE`).

