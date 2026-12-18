const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium, firefox, webkit } = require("playwright");
const axePath = require.resolve("axe-core/axe.min.js");

const baseAddress = process.env.DOCS_TEST_URL || "http://localhost:1313/";
const screenshotDirectory = process.env.DOCS_TEST_SCREENSHOTS;
const engine = process.env.DOCS_TEST_ENGINE || "chromium";
const browserOptions = process.env.DOCS_TEST_CHANNEL ? { channel: process.env.DOCS_TEST_CHANNEL } : {};
const href = (route) => new URL(route, baseAddress).href;
const firstPage = "field-guide/v2/start/first-page/";

async function waitForText(locator, expression) {
  await locator.filter({ hasText: expression }).waitFor();
}

async function accessibility(page) {
  await page.addScriptTag({ path: axePath });
  const violations = await page.evaluate(async () => {
    const result = await axe.run({ runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return result.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) }));
  });
  assert.deepEqual(violations, [], `Accessibility violations at ${page.url()}`);
}

async function verifyViewport(page) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    `Horizontal overflow at ${page.url()}`);
}

async function run() {
  const browser = await { chromium, firefox, webkit }[engine].launch(browserOptions);
  const failures = [];
  const auditedRoutes = new Set();
  try {
    const desktop = await browser.newContext({ viewport: { width: 1440, height: 960 }, acceptDownloads: true });
    const page = await desktop.newPage();
    page.on("pageerror", (error) => failures.push(error.message));
    page.on("console", (event) => {
      if (event.type() === "error") failures.push(event.text());
    });
    page.on("requestfailed", (request) => {
      const error = request.failure()?.errorText;
      const canceled = ["net::ERR_ABORTED", "NS_BINDING_ABORTED"].includes(error);
      if (!canceled) failures.push(`${error} ${request.url()}`);
    });
    page.on("response", (response) => {
      if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
    });
    async function inspect(route) {
      const response = await page.goto(href(route));
      assert([200, 304].includes(response.status()), `${route}: HTTP ${response.status()}`);
      assert.equal(await page.locator("main h1").count(), 1, route);
      await verifyViewport(page);
      await accessibility(page);
      auditedRoutes.add(route);
    }
    await inspect("");
    await page.keyboard.press("Tab");
    assert.equal(await page.locator(":focus").textContent(), "Skip to content");
    await page.keyboard.press("Enter");
    assert.equal(await page.locator(":focus").getAttribute("id"), "main-content");
    const browse = page.locator(".site-directory > summary");
    await browse.press("Enter");
    const directory = page.getByRole("navigation", { name: "Browse sections" });
    await directory.locator("summary").getByText("Field Guide", { exact: true }).press("Enter");
    await directory.locator("summary").getByText("Version 2", { exact: true }).press("Enter");
    assert.equal(await directory.getByRole("link", { name: "Get started" }).getAttribute("href"),
      new URL("field-guide/v2/start/", baseAddress).pathname);
    await directory.getByRole("link", { name: "Get started" }).press("Escape");
    assert.equal(await directory.isVisible(), false);
    assert.equal(await browse.evaluate((element) => element === document.activeElement), true);

    const headerNav = page.getByRole("navigation", { name: "Primary components" });
    const fgHeader = headerNav.locator(".header-dropdown > summary").filter({ hasText: "Field Guide" });
    await fgHeader.press("Enter");
    const fgPanel = fgHeader.locator("..");
    await fgPanel.locator(".header-submenu > summary").filter({ hasText: "Version 2" }).press("Enter");
    assert(await fgPanel.getByRole("link", { name: "Get started" }).isVisible());
    await fgPanel.getByRole("link", { name: "Get started" }).press("Escape");
    assert.equal(await fgPanel.evaluate((el) => el.open), false);
    const navigation = page.getByRole("navigation", { name: "Documentation", exact: true });
    const contentsFilter = navigation.getByRole("searchbox", { name: "Filter contents" });
    await contentsFilter.fill("record weather");
    assert(await navigation.getByRole("link", { name: "Record weather conditions" }).isVisible());
    assert.equal(await navigation.locator("summary").getByText("Equipment", { exact: true }).isVisible(), false);
    await contentsFilter.fill("not a navigation match");
    await waitForText(navigation.getByRole("status"), /^No pages match/);
    await contentsFilter.press("Escape");
    assert.equal(await contentsFilter.inputValue(), "");
    assert.equal(await navigation.getByRole("link", { name: "Record weather conditions" }).isVisible(), false);
    await contentsFilter.fill("checklist");
    await navigation.getByRole("button", { name: "Clear filter" }).click();
    assert.equal(await contentsFilter.inputValue(), "");
    await navigation.getByRole("button", { name: "Expand all sections" }).click();
    assert(await navigation.getByRole("link", { name: "Equipment checklist" }).isVisible());
    await navigation.getByRole("button", { name: "Collapse all sections" }).click();
    assert.equal(await navigation.getByRole("link", { name: "Equipment checklist" }).isVisible(), false);
    let branch = navigation;
    for (const label of ["Field Guide", "Get started", "Observations"]) {
      const summary = branch.locator("summary").getByText(label, { exact: true });
      await summary.press("Enter");
      branch = summary.locator("..");
      assert(await branch.evaluate((details) => details.open), label);
    }
    await branch.getByRole("link", { name: "Overview of Observations" }).click();
    assert.equal(page.url(), href("field-guide/v2/start/observations/"));
    await page.getByRole("navigation", { name: "In this article" }).getByRole("link", { name: "About these notes" }).click();
    assert.equal(page.url(), href("field-guide/v2/start/observations/#about-these-notes"));
    await navigation.getByRole("link", { name: "Record weather conditions" }).click();
    assert.equal(page.url(), href("field-guide/v2/start/observations/weather/"));
    assert.equal(await navigation.getByRole("link", { name: "Record weather conditions" }).getAttribute("aria-current"), "page");
    const otherBranch = navigation.locator("summary").getByText("Equipment", { exact: true });
    await otherBranch.click();
    await page.waitForFunction(() => {
      const sidebar = document.querySelector(".sidebar");
      return sessionStorage.getItem("documentation-branches:" + sidebar.dataset.root)?.includes("/equipment");
    });
    const observations = navigation.locator("summary").getByText("Observations", { exact: true });
    await observations.click();
    assert.equal(await observations.locator("..").evaluate((details) => details.open), false);
    await page.getByRole("link", { name: "Prepare for your field visit" }).click();
    assert.equal(page.url(), href(firstPage + "#prepare"));
    assert(await otherBranch.locator("..").evaluate((details) => details.open));
    const outline = page.getByRole("navigation", { name: "In this article" });
    const outlineBox = await outline.boundingBox();
    const articleBox = await page.locator(".article-body").boundingBox();
    assert(outlineBox.x > articleBox.x + articleBox.width, "The desktop outline is in the right rail");
    await page.getByRole("navigation", { name: "In this article" }).getByRole("link", { name: "Pack your supplies" }).click();
    assert.equal(page.url(), href(firstPage + "#pack-your-supplies"));
    await page.getByRole("navigation", { name: "Documentation versions" }).getByRole("link", { name: "Version 1" }).click();
    assert.equal(page.url(), href("field-guide/v1/start/first-page/"));
    await page.getByText("You are viewing an older version of the Field Guide.").waitFor();
    await page.getByRole("navigation", { name: "Documentation versions" }).getByRole("link", { name: "Version 2" }).click();
    assert.equal(page.url(), href(firstPage));
    assert.match(await page.locator("main").innerText(), /Check the weather before you leave/);
    assert.match(await page.locator("main pre").innerText(), /Riverside trail/);
    await page.getByRole("button", { name: "Copy link", exact: true }).click();
    await waitForText(page.locator(".article-tools").getByRole("status"), /^Link copied$/);
    await page.evaluate(() => { window.print = () => { window.printInvoked = true; }; });
    await page.getByRole("button", { name: "Print", exact: true }).click();
    assert(await page.evaluate(() => window.printInvoked));
    await page.emulateMedia({ media: "print" });
    assert.equal(await page.getByRole("banner").isVisible(), false);
    assert(await page.getByRole("heading", { name: "Plan a field visit" }).isVisible());
    await page.emulateMedia({ media: "screen" });
    const reading = page.getByRole("button", { name: "Reading view" });
    await reading.click();
    assert.equal(await reading.getAttribute("aria-pressed"), "true");
    assert.equal(await navigation.isVisible(), false);
    assert.equal(await outline.isVisible(), false);
    await reading.click();
    assert(await outline.isVisible());
    await page.getByRole("button", { name: "Copy code or example" }).click();
    await waitForText(page.locator(".code-tools").getByRole("status"), /^Copied$/);
    const wrapBtn = page.getByRole("button", { name: "Wrap", exact: true });
    await wrapBtn.click();
    assert.equal(await wrapBtn.getAttribute("aria-pressed"), "true");
    await wrapBtn.click();
    assert.equal(await wrapBtn.getAttribute("aria-pressed"), "false");

    const feedbackRegion = page.getByRole("region", { name: "Article feedback" });
    await feedbackRegion.getByRole("button", { name: "Yes" }).click();
    await waitForText(feedbackRegion.getByRole("status"), /Thanks for confirming/);

    await page.getByRole("navigation", { name: "Related pages" }).getByRole("link", { name: /Field visit checklist/ }).click();
    assert.equal(page.url(), href("field-guide/v2/start/visit-checklist/"));
    await page.getByRole("navigation", { name: "Related pages" }).getByRole("link", { name: /Observations/ }).click();
    assert.equal(page.url(), href("field-guide/v2/start/observations/"));
    await page.goto(href("field-guide/v2/start/observations/weather/"));
    await page.getByRole("navigation", { name: "Related pages" }).getByRole("link", { name: /Observations/ }).click();
    assert.equal(page.url(), href("field-guide/v2/start/observations/"));
    await page.goto(href("field-guide/v2/start/visit-checklist/"));
    await page.getByRole("navigation", { name: "Related pages" }).getByRole("link", { name: /Plan a field visit/ }).click();
    const map = page.getByRole("img", { name: "Route from the gate through the trail junction to the river overlook" });
    assert(await map.evaluate((image) => image.complete && image.naturalWidth > 0));
    const collapseImg = page.getByRole("button", { name: "Collapse image", exact: true });
    await collapseImg.click();
    assert.equal(await map.isVisible(), false);
    const expandImg = page.getByRole("button", { name: "Expand image", exact: true });
    await expandImg.click();
    assert(await map.isVisible());
    const enlarge = page.getByRole("button", { name: "Enlarge image" });
    await enlarge.click();
    const imagePreview = page.getByRole("dialog", { name: "Image preview" });
    await imagePreview.getByRole("img", { name: "Route from the gate through the trail junction to the river overlook" }).waitFor();
    await imagePreview.getByRole("button", { name: "Zoom in" }).click();
    await waitForText(imagePreview.locator(".image-zoom-level"), /^125%$/);
    await imagePreview.getByRole("button", { name: "Reset" }).click();
    await waitForText(imagePreview.locator(".image-zoom-level"), /^100%$/);
    await imagePreview.getByRole("button", { name: "Close image" }).click();
    assert.equal(await imagePreview.isVisible(), false);
    await page.locator(".image-expand:focus").waitFor();
    await enlarge.press("Enter");
    await page.keyboard.press("Escape");
    assert.equal(await imagePreview.isVisible(), false);

    await page.getByRole("button", { name: "Collapse images", exact: true }).click();
    assert.equal(await map.isVisible(), false);
    await page.getByRole("button", { name: "Expand images", exact: true }).click();
    assert(await map.isVisible());

    // Keyboard shortcuts help dialog (?)
    await page.keyboard.press("?");
    const shortcutsDialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await shortcutsDialog.waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await shortcutsDialog.isVisible(), false);

    // Quick search command palette (Ctrl+K)
    await page.keyboard.press("Control+k");
    const quickDialog = page.getByRole("dialog", { name: "Quick search" });
    await quickDialog.waitFor();
    await quickDialog.getByRole("searchbox").fill("checklist");
    await quickDialog.getByRole("link", { name: /Equipment checklist/ }).waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await quickDialog.isVisible(), false);

    // Theme switcher & dark mode accessibility
    await page.getByRole("button", { name: "Dark", exact: true }).click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(180);
    await accessibility(page);
    if (screenshotDirectory) {
      await page.screenshot({ path: path.join(screenshotDirectory, `${engine}-dark.png`), fullPage: true });
    }
    await page.getByRole("button", { name: "Light", exact: true }).click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
    const downloadLink = page.getByRole("link", { name: "Download the visit notes template" });
    const attachment = await downloadLink.getAttribute("href");
    const downloadStarted = page.waitForEvent("download");
    await downloadLink.click();
    const download = await downloadStarted;
    assert.equal(download.suggestedFilename(), "visit-notes.txt");
    assert.equal(await download.failure(), null);
    assert.match(await (await desktop.request.get(href(attachment))).text(), /Observations:/);
    await page.getByRole("link", { name: "equipment checklist", exact: true }).click();
    assert.equal(page.url(), href("equipment/v1/reference/checklist/#essentials"));
    await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Reference" }).click();
    assert.equal(page.url(), href("equipment/v1/reference/"));
    await page.goto(href("field-guide/v2/start/visit-checklist/"));
    await page.getByRole("link", { name: "Version 1 overview" }).click();
    assert.equal(page.url(), href("field-guide/v1/"));

    // Antora explore drawer & rich authoring showcase (Mermaid, code callouts, tabs)
    const exploreToggle = page.locator(".nav-explore-toggle");
    await exploreToggle.click();
    const exploreDrawer = page.locator(".nav-explore-drawer");
    await exploreDrawer.waitFor();
    await exploreDrawer.getByRole("link", { name: "Version 2" }).click();
    assert.equal(page.url(), href("field-guide/v2/"));
    await page.goto(href("guide/v1/authoring/blocks-and-macros/"));
    await page.locator(".mermaid svg").waitFor({ timeout: 10000 });
    await page.locator(".graphviz-diagram svg").waitFor({ timeout: 10000 });
    await page.locator(".nomnoml-diagram svg").waitFor({ timeout: 10000 });
    await page.locator(".wavedrom-diagram svg").waitFor({ timeout: 10000 });
    await page.locator(".chart-diagram canvas").waitFor({ timeout: 10000 });
    await page.locator(".article-body .katex").first().waitFor({ timeout: 10000 });
    await page.locator(".article-body .doc-emoji").first().waitFor();
    await page.locator(".article-body .code-line-hl").first().waitFor();
    const firstDiagEnlarge = page.locator(".diagram-enlarge-btn").first();
    await firstDiagEnlarge.click();
    const diagDialog = page.getByRole("dialog", { name: "Diagram preview" });
    await diagDialog.locator(".diagram-preview-svg svg").waitFor();
    await diagDialog.getByRole("button", { name: "Close image" }).click();
    assert.equal(await diagDialog.isVisible(), false);
    const firstDiagCollapse = page.locator(".diagram-collapse-btn").first();
    await firstDiagCollapse.click();
    assert.equal(await firstDiagCollapse.getAttribute("aria-expanded"), "false");
    await firstDiagCollapse.click();
    assert.equal(await firstDiagCollapse.getAttribute("aria-expanded"), "true");
    await accessibility(page);
    assert(await page.locator("pre b.conum").count() >= 2);
    assert(await page.locator(".colist li").count() >= 2);
    await page.goto(href("guide/v1/setup/files-and-folders/"));
    await page.locator(".graphviz-diagram svg").waitFor({ timeout: 10000 });
    await accessibility(page);
    await page.goto(href("guide/v1/setup/config/"));
    await page.locator(".nomnoml-diagram svg").waitFor({ timeout: 10000 });
    await accessibility(page);
    await page.goto(href("guide/v1/setup/install/"));
    await page.locator(".mermaid svg").waitFor({ timeout: 10000 });
    const ghTab = page.getByRole("tab", { name: "GitHub fallback" });
    await ghTab.click();
    assert.equal(await ghTab.getAttribute("aria-selected"), "true");
    await accessibility(page);

    await page.goto(href("guide/v1/authoring/reuse-and-profiling/"));
    await page.locator(".topic-type-pill.topic-concept").waitFor();
    await page.locator(".reltable-nav").waitFor();
    await page.locator(".dita-term").first().waitFor();
    const platFilter = page.locator("#profile-select-platform");
    await platFilter.waitFor();
    await platFilter.selectOption("windows");
    assert.equal(await page.locator('[data-cond-platform="linux"]').isVisible(), false);
    assert.equal(await page.locator('[data-cond-platform="windows"]').isVisible(), true);
    await platFilter.selectOption("all");
    assert.equal(await page.locator('[data-cond-platform="linux"]').isVisible(), true);
    await accessibility(page);

    await page.goto(href("guide/v1/dita-workflow/tutorial-task-topic/"));
    await page.locator(".topic-type-pill.topic-task").waitFor();
    await page.locator(".reltable-nav").waitFor();
    assert.match(await page.locator(".article-body").innerText(), /npx docs-cli check/);
    await accessibility(page);

    await page.getByRole("banner").getByRole("link", { name: "Documentation", exact: true }).click();
    assert.equal(page.url(), href(""));
    await page.waitForLoadState("domcontentloaded");
    await page.keyboard.press("Alt+Shift+k");
    await page.waitForURL(/search\/\?focus=/, { timeout: 7000 });
    await page.locator("#query:focus").waitFor({ timeout: 7000 });
    await page.getByLabel("Search terms").fill("pack your supplies");
    await page.getByRole("link", { name: "Jump to Pack your supplies" }).waitFor();
    await page.locator(".result-link mark, .result-preview mark").first().waitFor();
    await page.getByLabel("Search terms").press("ArrowDown");
    assert.equal(await page.locator(":focus").getAttribute("class"), "result-link");
    await page.keyboard.press("Escape");
    await page.locator("#query:focus").waitFor();
    await page.getByLabel("Component", { exact: true }).selectOption("Equipment");
    await waitForText(page.getByRole("status"), /No results/);
    await page.getByLabel("Component", { exact: true }).selectOption("Field Guide");
    await page.getByLabel("Version", { exact: true }).selectOption("/field-guide/v1");
    await waitForText(page.getByRole("status"), /No results/);
    await page.getByLabel("Version", { exact: true }).selectOption("/field-guide/v2");
    await page.getByRole("link", { name: "Jump to Pack your supplies" }).click();
    assert.equal(page.url(), href(firstPage + "#pack-your-supplies"));
    await page.goBack();
    assert.match(page.url(), /q=pack\+your\+supplies/);
    await page.getByRole("link", { name: "Jump to Pack your supplies" }).waitFor();
    await page.getByRole("link", { name: "Search documentation" }).click();
    await page.getByLabel("Search terms").fill("chekclist");
    await waitForText(page.getByRole("status"), /similar spelling/);
    assert.equal(await page.evaluate(() => typeof MiniSearch), "function");
    await page.getByRole("link", { name: "Clear search" }).click();
    await page.getByRole("heading", { name: "Browse by component" }).waitFor();
    await page.getByRole("link", { name: "Search documentation" }).click();
    await page.getByLabel("Search terms").fill("RIVERSIDE trail");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await waitForText(page.getByRole("status"), /^1 result$/);
    await page.getByRole("list", { name: "Search results" }).getByRole("link", { name: "Plan a field visit", exact: true }).click();
    assert.equal(page.url(), href(firstPage));
    await page.goBack();
    await waitForText(page.getByRole("status"), /^1 result$/);
    for (const [query, message] of [["zzzz-nonexistent", /No results/], ["***", /Enter at least/]]) {
      await page.getByLabel("Search terms").fill(query);
      await page.getByLabel("Search terms").press("Enter");
      await waitForText(page.getByRole("status"), message);
    }
    await page.getByLabel("Search terms").fill("preview");
    await page.getByLabel("Topic type", { exact: true }).selectOption("task");
    await page.getByRole("list", { name: "Search results" }).getByRole("link", { name: "Install and run", exact: true }).waitFor();
    await page.getByLabel("Topic type", { exact: true }).selectOption("");
    for (const route of [
      "guide/", "guide/v1/", "guide/v1/setup/", "guide/v1/setup/install/", "guide/v1/setup/files-and-folders/", "guide/v1/setup/config/", "guide/v1/setup/editors/",
      "guide/v1/authoring/", "guide/v1/authoring/pages-and-links/", "guide/v1/authoring/blocks-and-macros/", "guide/v1/authoring/reuse-and-profiling/",
      "guide/v1/authoring/versions-and-publish/", "guide/v1/authoring/cli-and-search/",
      "guide/v1/dita-workflow/", "guide/v1/dita-workflow/workflow-overview/", "guide/v1/dita-workflow/tutorial-task-topic/",
      "guide/v1/dita-workflow/tutorial-ditaval-publish/", "guide/v1/dita-workflow/workflow-checklist/",
      "field-guide/", "field-guide/v2/", "field-guide/v2/start/", firstPage,
      "field-guide/v2/start/visit-checklist/", "field-guide/v2/start/observations/",
      "field-guide/v2/start/observations/weather/", "field-guide/v1/", "field-guide/v1/start/",
      "field-guide/v1/start/first-page/", "equipment/", "equipment/v1/",
      "equipment/v1/reference/", "equipment/v1/reference/checklist/",
      "search/?q=weather",
    ]) await inspect(route);
    await waitForText(page.getByRole("status"), /results?/);
    await accessibility(page);

    const offline = await desktop.newPage();
    await offline.route("**/index.json", (route) => route.abort("failed"));
    await offline.goto(href("search/?q=weather"));
    await waitForText(offline.getByRole("status"), /Search is unavailable/);
    await offline.unroute("**/index.json");
    const bodyMatches = Array.from({ length: 31 }, (_, index) => ({
      title: `Entry ${index + 1}`, context: "Field Guide", text: "Use the quick route", url: href(firstPage),
    }));
    await offline.route("**/index.json", (route) => route.fulfill({ json: [
      ...bodyMatches,
      { title: "Quick planning route", context: "", text: "", url: href(firstPage) },
      { title: "Quick route", context: "Field Guide", text: "", url: href(firstPage) },
      { title: "Excluded", context: "", text: "Quick", url: href(firstPage) },
      { title: "Café information", context: "", text: "", url: href(firstPage) },
    ] }));
    await offline.goto(href("search/?q=Ｑｕｉｃｋ+route"));
    await waitForText(offline.getByRole("status"), /^Showing 30 of 33 results/);
    const ranked = offline.getByRole("list", { name: "Search results" }).getByRole("link");
    assert.equal(await ranked.count(), 30);
    assert.deepEqual((await ranked.allTextContents()).slice(0, 2), ["Quick route", "Quick planning route"]);
    await offline.getByRole("button", { name: "Show more results" }).click();
    assert.equal(await ranked.count(), 33);
    await offline.getByLabel("Search terms").fill("cafe");
    await waitForText(offline.getByRole("status"), /^1 result$/);
    assert.equal(await offline.locator(".result-link mark").textContent(), "Café");
    const noScript = await browser.newContext({ javaScriptEnabled: false });
    const fallback = await noScript.newPage();
    await fallback.goto(href("search/?q=weather"));
    const fallbackMessage = fallback.locator("noscript p");
    await fallbackMessage.waitFor();
    assert.match(await fallbackMessage.textContent(), /Search requires JavaScript/);
    const fallbackNavigation = fallback.getByRole("navigation", { name: "Documentation", exact: true });
    await fallbackNavigation.locator("summary").getByText("Field Guide", { exact: true }).click();
    assert(await fallbackNavigation.locator("summary").getByText("Get started", { exact: true }).isVisible());

    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 920 });
      for (const route of ["", firstPage, "search/?q=weather"]) {
        await page.goto(href(route));
        if (route.startsWith("search")) await waitForText(page.getByRole("status"), /results?/);
        await verifyViewport(page);
        if (width === 320 || width === 1440) await accessibility(page);
      }
      if (width === 390) {
        await page.goto(href(firstPage));
        const compactToggle = page.locator(".sidebar-toggle");
        assert.equal(await navigation.isVisible(), false);
        await compactToggle.press("Space");
        assert(await navigation.isVisible());
        assert(await navigation.locator('a[aria-current="page"]').filter({ hasText: "Plan a field visit" }).isVisible());
        await compactToggle.click();
        assert.equal(await navigation.isVisible(), false);
        const inlineOutline = page.locator(".outline-panel > summary");
        const inlineOutlineNavigation = page.getByRole("navigation", { name: "In this article" });
        assert.equal(await inlineOutlineNavigation.isVisible(), false);
        await inlineOutline.press("Enter");
        assert(await inlineOutlineNavigation.isVisible());
        await inlineOutlineNavigation.getByRole("link", { name: "Pack your supplies" }).click();
        assert.equal(page.url(), href(firstPage + "#pack-your-supplies"));
        await page.getByRole("button", { name: "Enlarge image" }).click();
        await verifyViewport(page);
        await page.getByRole("dialog").getByRole("button", { name: "Close image" }).click();
      }
      if (screenshotDirectory && (width === 390 || width === 1440)) {
        await page.goto(href(firstPage));
        await page.screenshot({ path: path.join(screenshotDirectory, `${engine}-${width}.png`), fullPage: true });
        if (width === 1440) {
          await page.goto(href("search/?q=pack+your+supplies"));
          await page.getByRole("link", { name: "Jump to Pack your supplies" }).waitFor();
          await page.screenshot({ path: path.join(screenshotDirectory, `${engine}-search.png`), fullPage: true });
        }
      }
    }
    await page.goto(href(firstPage));
    const footer = page.getByRole("contentinfo");
    await footer.getByRole("link", { name: "Back to top" }).click();
    assert.equal(new URL(page.url()).hash, "#page-start");
    await page.waitForFunction(() => scrollY < 2);
    assert.deepEqual(failures, [], "Unexpected console errors, failed requests, or HTTP errors");
    console.log(`${browser.version()} (${engine}): ${auditedRoutes.size} routes audited, five viewport widths passed, no unexpected browser or network errors.`);
  } finally {
    await browser.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

