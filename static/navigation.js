(() => {
  const root = document.documentElement;

  /* ---- Theme management (Light / Dark / Auto) ---- */
  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  let renderPageDiagrams = () => {};

  function applyTheme(mode) {
    const resolved = mode === "auto" ? (systemDark.matches ? "dark" : "light") : mode;
    root.dataset.themeMode = mode;
    root.dataset.theme = resolved;
    for (const button of document.querySelectorAll("[data-theme-set]")) {
      button.setAttribute("aria-pressed", String(button.dataset.themeSet === mode));
    }
    const cycle = document.querySelector("[data-theme-cycle]");
    if (cycle) {
      const labels = { light: "Light theme (switch to dark)", dark: "Dark theme (switch to auto)", auto: "System theme (switch to light)" };
      cycle.setAttribute("aria-label", labels[mode] || "Switch color theme");
      cycle.setAttribute("title", labels[mode] || "Switch color theme");
      cycle.dataset.mode = mode;
    }
    renderPageDiagrams(resolved);
  }
  const initialMode = root.dataset.themeMode || "auto";
  const cycleBtn = document.querySelector("[data-theme-cycle]");
  if (cycleBtn) {
    cycleBtn.hidden = false;
    cycleBtn.addEventListener("click", () => {
      const order = ["light", "dark", "auto"];
      const current = root.dataset.themeMode || "auto";
      const next = order[(order.indexOf(current) + 1) % order.length];
      try { localStorage.setItem("docs-theme", next); } catch {}
      applyTheme(next);
    });
  }
  for (const button of document.querySelectorAll("[data-theme-set]")) {
    button.addEventListener("click", () => {
      const next = button.dataset.themeSet;
      try { localStorage.setItem("docs-theme", next); } catch {}
      applyTheme(next);
    });
  }
  systemDark.addEventListener("change", () => {
    if ((root.dataset.themeMode || "auto") === "auto") applyTheme("auto");
  });
  applyTheme(initialMode);

  /* ---- Responsive Sidebar & Outline Collapse ---- */
  const navigation = document.querySelector(".sidebar");
  const compact = matchMedia("(max-width: 48rem)");
  const adjustSidebar = () => { if (navigation) navigation.open = !compact.matches; };
  compact.addEventListener("change", adjustSidebar);
  adjustSidebar();

  const outlinePanel = document.querySelector(".outline-panel");
  if (outlinePanel) {
    const inline = matchMedia("(max-width: 67rem)");
    const adjustOutline = () => { outlinePanel.open = !inline.matches; };
    inline.addEventListener("change", adjustOutline);
    adjustOutline();
  }

  /* ---- Header Multilevel Dropdowns, Browse Directory & Explore Drawer ---- */
  const headerMenus = [...document.querySelectorAll(".header-dropdown, .site-directory, .nav-explore-panel")];
  for (const menu of headerMenus) {
    const toggle = menu.querySelector(":scope > summary");
    menu.addEventListener("toggle", () => {
      if (menu.open) {
        for (const other of headerMenus) {
          if (other !== menu && other.open) other.open = false;
        }
      }
    });
    menu.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        menu.open = false;
        toggle?.focus();
      }
    });
  }
  document.addEventListener("pointerdown", (event) => {
    for (const menu of headerMenus) {
      if (menu.open && !menu.contains(event.target)) menu.open = false;
    }
  });

  /* ---- Left Navigation: Persistence, Bulk Expand/Collapse, and Filter ---- */
  const filter = document.querySelector("#nav-filter");
  const filterClear = document.querySelector(".nav-filter-clear");
  const tree = document.querySelector("#contents-tree");
  const filterStatus = document.querySelector(".nav-filter-status");
  const bulkActions = document.querySelector(".sidebar-bulk-actions");
  if (navigation && tree && filter) {
    const navBranches = [...tree.querySelectorAll("details")];
    let expanded;
    filter.closest(".nav-filter").hidden = false;
    if (bulkActions && navBranches.length) bulkActions.hidden = false;
    const storageKey = "documentation-branches:" + navigation.dataset.root;

    function saveBranches() {
      if (expanded) return;
      try {
        const openPaths = navBranches.filter((item) => item.open).map((item) => item.dataset.section);
        sessionStorage.setItem(storageKey, JSON.stringify(openPaths));
      } catch {
        // Tab storage is optional.
      }
    }

    try {
      const saved = new Set(JSON.parse(sessionStorage.getItem(storageKey) || "[]"));
      for (const branch of navBranches) branch.open ||= saved.has(branch.dataset.section);
    } catch {
      // Navigation remains usable if tab storage is unavailable.
    }
    for (const branch of navBranches) {
      branch.addEventListener("toggle", saveBranches);
    }

    document.querySelector(".nav-expand-all")?.addEventListener("click", () => {
      for (const branch of navBranches) branch.open = true;
      saveBranches();
    });
    document.querySelector(".nav-collapse-all")?.addEventListener("click", () => {
      for (const branch of navBranches) branch.open = false;
      saveBranches();
    });

    function filterContents() {
      const query = filter.value.trim().toLowerCase();
      if (filterClear) filterClear.hidden = !filter.value;
      if (!query) {
        for (const item of tree.querySelectorAll("li[hidden]")) item.hidden = false;
        if (expanded) {
          for (const branch of navBranches) branch.open = expanded.get(branch);
        }
        expanded = undefined;
        filterStatus.hidden = true;
        return;
      }
      expanded ??= new Map(navBranches.map((branch) => [branch, branch.open]));
      function visit(item, inherited) {
        const branch = item.querySelector(":scope > details");
        const label = branch?.querySelector(":scope > summary") || item.querySelector(":scope > a");
        const match = inherited || label.textContent.toLowerCase().includes(query);
        const descendants = branch ? [...branch.querySelectorAll(":scope > ul > li")] : [];
        const childMatch = descendants.map((child) => visit(child, match)).some(Boolean);
        item.hidden = !match && !childMatch;
        if (branch) branch.open = !item.hidden;
        return !item.hidden;
      }
      for (const item of tree.querySelectorAll(":scope > ul > li")) visit(item, false);
      const found = [...tree.querySelectorAll("a")].filter((link) => !link.closest("[hidden]")).length;
      filterStatus.textContent = found ? (found === 1 ? "1 page shown" : found + " pages shown") : "No pages match.";
      filterStatus.hidden = false;
    }
    filter.addEventListener("input", filterContents);
    filter.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && filter.value) {
        filter.value = "";
        filterContents();
      }
    });
    filterClear?.addEventListener("click", () => {
      filter.value = "";
      filterContents();
      filter.focus();
    });

    const activeLink = tree.querySelector('[aria-current="page"]');
    const scrollContainer = navigation.querySelector(".sidebar-scroll");
    if (activeLink && scrollContainer && !compact.matches) {
      requestAnimationFrame(() => {
        const navRect = scrollContainer.getBoundingClientRect();
        const linkRect = activeLink.getBoundingClientRect();
        if (linkRect.top < navRect.top + 60 || linkRect.bottom > navRect.bottom - 20) {
          activeLink.scrollIntoView({ block: "nearest" });
        }
      });
    }
  }

  /* ---- Article Toolbar (Copy link, Print, Reading view) ---- */
  const pageTools = document.querySelector(".article-tools");
  if (pageTools) {
    const print = pageTools.querySelector("[data-page-print]");
    const copy = pageTools.querySelector("[data-page-copy]");
    const feedback = pageTools.querySelector(".article-tools-status");
    const reading = pageTools.querySelector("[data-reading-view]");
    pageTools.hidden = false;
    print.addEventListener("click", () => window.print());
    reading.addEventListener("click", () => {
      const enabled = document.body.classList.toggle("reading-view");
      reading.setAttribute("aria-pressed", String(enabled));
    });
    if (navigator.clipboard) {
      copy.hidden = false;
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(location.href);
          feedback.textContent = "Link copied";
        } catch {
          feedback.textContent = "Copy the URL from the address bar.";
        }
        feedback.hidden = false;
      });
    }
  }

  /* ---- Article Feedback Widget ---- */
  const feedbackBox = document.querySelector(".article-feedback");
  if (feedbackBox) {
    feedbackBox.hidden = false;
    const status = feedbackBox.querySelector(".feedback-status");
    const buttons = [...feedbackBox.querySelectorAll("[data-feedback]")];
    const feedbackKey = "docs-feedback:" + location.pathname;
    try {
      const prior = sessionStorage.getItem(feedbackKey);
      if (prior) {
        for (const btn of buttons) btn.setAttribute("aria-pressed", String(btn.dataset.feedback === prior));
        status.textContent = prior === "yes" ? "Thanks for confirming this page helped." : "Thanks for your feedback.";
        status.hidden = false;
      }
    } catch {}
    for (const btn of buttons) {
      btn.addEventListener("click", () => {
        const choice = btn.dataset.feedback;
        for (const b of buttons) b.setAttribute("aria-pressed", String(b === btn));
        status.textContent = choice === "yes" ? "Thanks for confirming this page helped." : "Thanks for your feedback.";
        status.hidden = false;
        try { sessionStorage.setItem(feedbackKey, choice); } catch {}
      });
    }
  }

  /* ---- Content Tabs (Synced across pages by label) ---- */
  const tabGroups = [...document.querySelectorAll(".doc-tabs")];
  function activateTab(tablist, targetTab, persist = true) {
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    const container = tablist.closest(".doc-tabs");
    for (const tab of tabs) {
      const selected = tab === targetTab;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      const panel = container.querySelector("#" + tab.getAttribute("aria-controls"));
      if (panel) panel.hidden = !selected;
    }
    if (persist) {
      const groupName = container.dataset.tabGroup;
      const label = targetTab.dataset.tabLabel;
      try { localStorage.setItem("docs-tab:" + groupName, label); } catch {}
      for (const other of tabGroups) {
        if (other !== container && other.dataset.tabGroup === groupName) {
          const match = [...other.querySelectorAll('[role="tab"]')].find((t) => t.dataset.tabLabel === label);
          if (match) activateTab(other.querySelector('[role="tablist"]'), match, false);
        }
      }
    }
  }
  for (const group of tabGroups) {
    const tablist = group.querySelector('[role="tablist"]');
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    try {
      const saved = localStorage.getItem("docs-tab:" + group.dataset.tabGroup);
      const match = saved && tabs.find((t) => t.dataset.tabLabel === saved);
      if (match) activateTab(tablist, match, false);
    } catch {}
    tablist.addEventListener("click", (event) => {
      const tab = event.target.closest('[role="tab"]');
      if (tab) activateTab(tablist, tab);
    });
    tablist.addEventListener("keydown", (event) => {
      const current = tabs.indexOf(document.activeElement);
      if (current < 0) return;
      let next = -1;
      if (event.key === "ArrowRight") next = (current + 1) % tabs.length;
      else if (event.key === "ArrowLeft") next = (current - 1 + tabs.length) % tabs.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = tabs.length - 1;
      if (next >= 0) {
        event.preventDefault();
        tabs[next].focus();
        activateTab(tablist, tabs[next]);
      }
    });
  }

  /* ---- Unified Diagram & Math Plugins (Lazy-loaded per page, Theme-aware, Zoom/Collapse/Copy) ---- */
  const assetCache = new Map();
  function loadScript(src) {
    if (!src) return Promise.reject(new Error("Missing script URL"));
    if (assetCache.has(src)) return assetCache.get(src);
    const p = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
    assetCache.set(src, p);
    return p;
  }
  function loadStyle(href) {
    if (!href) return Promise.resolve();
    if (assetCache.has(href)) return assetCache.get(href);
    const p = new Promise((resolve) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      link.onload = resolve;
      link.onerror = resolve;
      document.head.append(link);
    });
    assetCache.set(href, p);
    return p;
  }

  for (const code of document.querySelectorAll(
    '.article-body pre code[data-lang="mermaid"], .article-body pre code.language-mermaid, ' +
    '.article-body pre code[data-lang="graphviz"], .article-body pre code.language-graphviz, ' +
    '.article-body pre code[data-lang="dot"], .article-body pre code.language-dot, ' +
    '.article-body pre code[data-lang="nomnoml"], .article-body pre code.language-nomnoml, ' +
    '.article-body pre code[data-lang="wavedrom"], .article-body pre code.language-wavedrom, ' +
    '.article-body pre code[data-lang="chart"], .article-body pre code.language-chart'
  )) {
    const rawLang = (code.dataset.lang || (code.className.match(/language-([a-z0-9_-]+)/i)?.[1]) || "").toLowerCase();
    const kind = rawLang === "dot" ? "graphviz" : rawLang;
    const pre = code.closest("pre");
    const container = pre?.closest(".listingblock") || pre;
    if (!container || container.closest(".diagram-block")) continue;
    const figure = document.createElement("figure");
    figure.className = `diagram-block ${kind}-wrap`;
    figure.dataset.diagram = kind;
    if (kind === "mermaid") {
      const m = document.createElement("div");
      m.className = "mermaid";
      m.textContent = code.textContent.trim();
      figure.append(m);
    } else {
      const stage = document.createElement("div");
      stage.className = `diagram-stage ${kind}-diagram`;
      const srcPre = document.createElement("pre");
      srcPre.className = "diagram-src";
      srcPre.textContent = code.textContent.trim();
      stage.append(srcPre);
      figure.append(stage);
    }
    container.replaceWith(figure);
  }

  const diagramBlocks = [...document.querySelectorAll(".article-body .diagram-block")];
  for (const fig of diagramBlocks) {
    const kind = fig.dataset.diagram || "diagram";
    const engine = fig.dataset.diagramEngine || "";
    const srcEl = fig.querySelector(".mermaid, .diagram-src");
    const rawSrc = (srcEl?.textContent || "").trim();
    fig.dataset.diagramSrc = rawSrc;
    const captionEl = fig.querySelector("figcaption");
    const labelText = captionEl?.textContent.trim() || `${kind} diagram`;

    const bar = document.createElement("div");
    bar.className = "diagram-tools";
    const badge = document.createElement("span");
    badge.className = "diagram-lang";
    badge.textContent = engine ? `${kind} · ${engine}` : kind;

    const actions = document.createElement("div");
    actions.className = "diagram-actions";
    const status = document.createElement("span");
    status.className = "diagram-status";
    status.setAttribute("role", "status");

    const enlargeBtn = document.createElement("button");
    enlargeBtn.type = "button";
    enlargeBtn.className = "diagram-enlarge-btn";
    enlargeBtn.textContent = "Enlarge";
    enlargeBtn.setAttribute("aria-label", `Enlarge ${labelText}`);

    const collapseBtn = document.createElement("button");
    collapseBtn.type = "button";
    collapseBtn.className = "diagram-collapse-btn";
    collapseBtn.setAttribute("aria-expanded", "true");
    collapseBtn.textContent = "Collapse";
    collapseBtn.setAttribute("aria-label", `Collapse ${labelText}`);

    actions.append(status, enlargeBtn, collapseBtn);
    if (navigator.clipboard) {
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "diagram-copy-btn";
      copyBtn.textContent = "Copy source";
      copyBtn.setAttribute("aria-label", `Copy ${labelText} source`);
      copyBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(rawSrc);
          status.textContent = "Copied";
        } catch {
          status.textContent = "Copy failed";
        }
      });
      actions.append(copyBtn);
    }
    bar.append(badge, actions);

    const collapsedNote = document.createElement("p");
    collapsedNote.className = "diagram-collapsed-note";
    collapsedNote.hidden = true;
    collapsedNote.textContent = `Diagram collapsed: ${labelText}`;

    const stageEl = fig.querySelector(".mermaid, .diagram-stage");
    fig.prepend(bar);
    fig.insertBefore(collapsedNote, captionEl || null);

    collapseBtn.addEventListener("click", () => {
      const collapsed = !collapsedNote.hidden;
      const next = !collapsed;
      if (stageEl) stageEl.hidden = next;
      collapsedNote.hidden = !next;
      fig.classList.toggle("is-collapsed", next);
      collapseBtn.setAttribute("aria-expanded", String(!next));
      collapseBtn.textContent = next ? "Expand" : "Collapse";
      collapseBtn.setAttribute("aria-label", `${next ? "Expand" : "Collapse"} ${labelText}`);
      enlargeBtn.hidden = next;
    });
  }

  let vizInstancePromise;
  let chartInstances = new WeakMap();
  renderPageDiagrams = async (theme) => {
    const isDark = theme === "dark";
    const byKind = (k) => diagramBlocks.filter((b) => b.dataset.diagram === k);

    const mermaidBlocks = byKind("mermaid");
    if (mermaidBlocks.length && document.body.dataset.mermaid) {
      try {
        await loadScript(document.body.dataset.mermaid);
        if (typeof mermaid !== "undefined") {
          mermaid.initialize({ startOnLoad: false, theme: isDark ? "dark" : "default" });
          const nodes = [];
          for (const b of mermaidBlocks) {
            const node = b.querySelector(".mermaid");
            if (!node) continue;
            node.removeAttribute("data-processed");
            node.textContent = b.dataset.diagramSrc || "";
            nodes.push(node);
          }
          await mermaid.run({ nodes });
          for (const b of mermaidBlocks) {
            const svg = b.querySelector(".mermaid svg");
            if (svg) {
              svg.setAttribute("role", "img");
              svg.setAttribute("aria-label", b.querySelector("figcaption")?.textContent.trim() || "Mermaid diagram");
            }
          }
        }
      } catch {
        // Leave source text readable if diagram script fails to load.
      }
    }

    const gvBlocks = byKind("graphviz");
    if (gvBlocks.length && document.body.dataset.viz) {
      try {
        await loadScript(document.body.dataset.viz);
        if (typeof Viz !== "undefined") {
          vizInstancePromise ??= Viz.instance();
          const viz = await vizInstancePromise;
          for (const b of gvBlocks) {
            const stage = b.querySelector(".diagram-stage");
            if (!stage) continue;
            const engine = b.dataset.diagramEngine || "dot";
            const opts = isDark
              ? {
                  engine,
                  graphAttributes: { bgcolor: "transparent", color: "#94a3b8", fontcolor: "#e2e8f0" },
                  nodeAttributes: { color: "#64748b", fillcolor: "#1e293b", fontcolor: "#e2e8f0" },
                  edgeAttributes: { color: "#94a3b8", fontcolor: "#cbd5e1" },
                }
              : {
                  engine,
                  graphAttributes: { bgcolor: "transparent", color: "#334155", fontcolor: "#0f172a" },
                  nodeAttributes: { color: "#475569", fillcolor: "#ffffff", fontcolor: "#0f172a" },
                  edgeAttributes: { color: "#475569", fontcolor: "#334155" },
                };
            const svg = viz.renderSVGElement(b.dataset.diagramSrc || "", opts);
            svg.setAttribute("role", "img");
            svg.setAttribute("aria-label", b.querySelector("figcaption")?.textContent.trim() || "Graphviz diagram");
            stage.replaceChildren(svg);
          }
        }
      } catch {}
    }

    const nomBlocks = byKind("nomnoml");
    if (nomBlocks.length && document.body.dataset.nomnoml) {
      try {
        if (document.body.dataset.graphre) await loadScript(document.body.dataset.graphre);
        await loadScript(document.body.dataset.nomnoml);
        if (typeof nomnoml !== "undefined") {
          const preamble = isDark
            ? "#stroke: #94a3b8\n#fill: #1e293b; #0f172a\n#background: transparent\n#font: Inter, system-ui, sans-serif\n"
            : "#stroke: #334155\n#fill: #ffffff; #f1f5f9\n#background: transparent\n#font: Inter, system-ui, sans-serif\n";
          for (const b of nomBlocks) {
            const stage = b.querySelector(".diagram-stage");
            if (!stage) continue;
            const src = b.dataset.diagramSrc || "";
            const hasDirectives = /^#(stroke|fill|background):/m.test(src);
            const svgStr = nomnoml.renderSvg((hasDirectives ? "" : preamble) + src);
            stage.innerHTML = svgStr;
            const svg = stage.querySelector("svg");
            if (svg) {
              svg.style.color = isDark ? "#e2e8f0" : "#0f172a";
              svg.setAttribute("role", "img");
              svg.setAttribute("aria-label", b.querySelector("figcaption")?.textContent.trim() || "Nomnoml diagram");
            }
          }
        }
      } catch {}
    }

    const waveBlocks = byKind("wavedrom");
    if (waveBlocks.length && document.body.dataset.wavedrom) {
      try {
        await loadScript(document.body.dataset.wavedromLight);
        if (isDark && document.body.dataset.wavedromDark) await loadScript(document.body.dataset.wavedromDark);
        await loadScript(document.body.dataset.wavedrom);
        if (typeof wavedrom !== "undefined" && typeof WaveSkin !== "undefined") {
          waveBlocks.forEach((b, idx) => {
            const stage = b.querySelector(".diagram-stage");
            if (!stage) return;
            const cfg = JSON.parse(b.dataset.diagramSrc || "{}");
            const themed = { ...cfg, config: { ...(cfg.config || {}), skin: isDark ? "dark" : (cfg.config?.skin || "default") } };
            const onmlTree = wavedrom.renderAny(idx, themed, WaveSkin);
            stage.innerHTML = wavedrom.onml.stringify(onmlTree);
            const svg = stage.querySelector("svg");
            if (svg) {
              svg.setAttribute("role", "img");
              svg.setAttribute("aria-label", b.querySelector("figcaption")?.textContent.trim() || "WaveDrom timing diagram");
            }
          });
        }
      } catch {}
    }

    const chartBlocks = byKind("chart");
    if (chartBlocks.length && document.body.dataset.chartjs) {
      try {
        await loadScript(document.body.dataset.chartjs);
        if (typeof Chart !== "undefined") {
          const textColor = isDark ? "#cbd5e1" : "#334155";
          const gridColor = isDark ? "rgba(148, 163, 184, 0.18)" : "rgba(15, 23, 42, 0.1)";
          for (const b of chartBlocks) {
            const stage = b.querySelector(".diagram-stage");
            if (!stage) continue;
            const prev = chartInstances.get(stage);
            if (prev) prev.destroy();
            const cfg = JSON.parse(b.dataset.diagramSrc || "{}");
            cfg.options ??= {};
            cfg.options.responsive = true;
            cfg.options.maintainAspectRatio = true;
            cfg.options.plugins ??= {};
            cfg.options.plugins.legend ??= {};
            cfg.options.plugins.legend.labels = { color: textColor, ...(cfg.options.plugins.legend.labels || {}) };
            if (!["pie", "doughnut", "polarArea"].includes(cfg.type)) {
              cfg.options.scales ??= {};
              for (const axis of ["x", "y"]) {
                cfg.options.scales[axis] ??= {};
                cfg.options.scales[axis].ticks = { color: textColor, ...(cfg.options.scales[axis].ticks || {}) };
                cfg.options.scales[axis].grid = { color: gridColor, ...(cfg.options.scales[axis].grid || {}) };
              }
            }
            const canvas = document.createElement("canvas");
            canvas.setAttribute("role", "img");
            canvas.setAttribute("aria-label", b.querySelector("figcaption")?.textContent.trim() || "Chart diagram");
            stage.replaceChildren(canvas);
            chartInstances.set(stage, new Chart(canvas, cfg));
          }
        }
      } catch {}
    }
  };
  renderPageDiagrams(root.dataset.theme || "light");

  /* ---- KaTeX Math Rendering (Lazy-loaded only when [stem] / math is present) ---- */
  const articleEl = document.querySelector(".article-body");
  const hasMath = Boolean(
    articleEl?.querySelector(".stemblock") ||
    (articleEl && /\\\(|\\\[|\$\$/.test(articleEl.textContent))
  );
  if (hasMath && document.body.dataset.katexJs && document.body.dataset.katexAuto) {
    Promise.all([
      loadStyle(document.body.dataset.katexCss),
      loadScript(document.body.dataset.katexJs).then(() => loadScript(document.body.dataset.katexAuto)),
    ]).then(() => {
      if (typeof renderMathInElement === "function") {
        renderMathInElement(articleEl, {
          delimiters: [
            { left: "$$", right: "$$", display: true },
            { left: "\\[", right: "\\]", display: true },
            { left: "\\(", right: "\\)", display: false },
          ],
          throwOnError: false,
        });
      }
    }).catch(() => {});
  }

  /* ---- Code Blocks: Syntax Highlighting (preserving AsciiDoc callouts), Wrap, Copy ---- */
  if (typeof Prism !== "undefined") {
    for (const code of document.querySelectorAll(".article-body pre code[data-lang]")) {
      const lang = code.dataset.lang;
      if (lang && !code.classList.contains("language-" + lang)) {
        code.classList.add("language-" + lang);
      }
      const conums = [];
      for (const marker of code.querySelectorAll("b.conum, i.conum")) {
        const value = marker.dataset.value || marker.textContent.replace(/[()]/g, "").trim();
        const alpha = String(conums.length).split("").map((d) => String.fromCharCode(65 + Number(d))).join("");
        const placeholder = `CONUMX${alpha}X`;
        conums.push(value);
        if (marker.tagName === "I") {
          const sibling = marker.nextElementSibling;
          if (sibling && sibling.tagName === "B") sibling.remove();
        }
        marker.replaceWith(document.createTextNode(placeholder));
      }
      Prism.highlightElement(code);
      if (conums.length) {
        code.innerHTML = code.innerHTML.replace(/CONUMX([A-J]+)X/g, (_, alpha) => {
          const idx = Number(alpha.split("").map((c) => c.charCodeAt(0) - 65).join(""));
          const val = conums[idx] || "";
          return `<b class="conum">${val}</b>`;
        });
      }
    }
  }
  for (const conum of document.querySelectorAll(".colist i.conum[data-value]")) {
    const val = conum.dataset.value;
    const sibling = conum.nextElementSibling;
    if (sibling && sibling.tagName === "B") sibling.remove();
    conum.textContent = val;
  }

  for (const block of document.querySelectorAll(".article-body pre")) {
    const code = block.querySelector("code[data-lang], code[class*='language-']");
    const langMatch = code?.className.match(/language-([a-z0-9_-]+)/i);
    const lang = code?.dataset.lang || (langMatch ? langMatch[1] : "text");
    const listingBlock = block.closest(".listingblock");
    const titleEl = listingBlock?.querySelector(":scope > .title");
    const wrapper = document.createElement("div");
    wrapper.className = "code-block";
    block.tabIndex = 0;
    const header = document.createElement("div");
    header.className = "code-tools";
    const badge = document.createElement("span");
    badge.className = "code-lang";
    badge.textContent = titleEl ? `${lang} · ${titleEl.textContent.trim()}` : lang;
    if (titleEl) titleEl.remove();
    const actions = document.createElement("div");
    actions.className = "code-actions";
    const status = document.createElement("span");
    status.className = "code-status";
    status.setAttribute("role", "status");
    const wrapBtn = document.createElement("button");
    wrapBtn.type = "button";
    wrapBtn.className = "code-wrap-btn";
    wrapBtn.setAttribute("aria-pressed", "false");
    wrapBtn.textContent = "Wrap";
    wrapBtn.addEventListener("click", () => {
      const wrapped = block.classList.toggle("is-wrapped");
      wrapBtn.setAttribute("aria-pressed", String(wrapped));
    });
    actions.append(status, wrapBtn);
    if (navigator.clipboard) {
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "code-copy-btn";
      copyBtn.textContent = "Copy";
      copyBtn.setAttribute("aria-label", "Copy code or example");
      copyBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(block.textContent);
          status.textContent = "Copied";
          copyBtn.classList.add("is-copied");
        } catch {
          status.textContent = "Select the text to copy it.";
        }
      });
      actions.append(copyBtn);
    }
    header.append(badge, actions);
    block.before(wrapper);
    wrapper.append(header, block);
    const hlClass = [...(listingBlock?.classList || [])].find((c) => c.startsWith("hl-"));
    if (hlClass && code) {
      const targetLines = new Set();
      for (const part of hlClass.slice(3).split("_")) {
        const range = part.match(/^(\d+)\.\.(\d+)$/);
        if (range) {
          for (let n = Number(range[1]); n <= Number(range[2]); n++) targetLines.add(n);
        } else if (/^\d+$/.test(part)) {
          targetLines.add(Number(part));
        }
      }
      if (targetLines.size) {
        code.innerHTML = code.innerHTML
          .split("\n")
          .map((line, idx) => (targetLines.has(idx + 1) ? `<span class="code-line-hl">${line || " "}</span>` : line))
          .join("\n");
      }
    }
  }

  for (const tbl of document.querySelectorAll(".article-body table:not(.admonitionblock table):not(.colist table):not(.hdlist table)")) {
    tbl.setAttribute("tabindex", "0");
    if (!tbl.getAttribute("aria-label") && !tbl.querySelector("caption")) {
      tbl.setAttribute("aria-label", "Data table");
    }
  }

  /* ---- Image & Diagram Expand (Lightbox with Zoom) and Inline Collapse/Expand ---- */
  const imagePreview = document.querySelector(".image-preview");
  const bulkImagesBtn = document.querySelector("[data-images-toggle]");
  const imageToggles = [];
  if (imagePreview?.showModal) {
    const display = imagePreview.querySelector("img");
    const svgDisplay = imagePreview.querySelector(".diagram-preview-svg");
    const titleEl = imagePreview.querySelector("#image-preview-title");
    const captionEl = imagePreview.querySelector(".image-preview-caption");
    const zoomLevelEl = imagePreview.querySelector(".image-zoom-level");
    const zoomInBtn = imagePreview.querySelector("[data-zoom-in]");
    const zoomOutBtn = imagePreview.querySelector("[data-zoom-out]");
    const zoomResetBtn = imagePreview.querySelector("[data-zoom-reset]");
    let zoom = 1;
    let opener;

    function setZoom(next) {
      zoom = Math.min(2.5, Math.max(0.5, Math.round(next * 100) / 100));
      const tx = zoom === 1 ? "" : `scale(${zoom})`;
      display.style.transform = tx;
      if (svgDisplay) svgDisplay.style.transform = tx;
      if (zoomLevelEl) zoomLevelEl.textContent = `${Math.round(zoom * 100)}%`;
    }
    zoomInBtn?.addEventListener("click", () => setZoom(zoom + 0.25));
    zoomOutBtn?.addEventListener("click", () => setZoom(zoom - 0.25));
    zoomResetBtn?.addEventListener("click", () => setZoom(1));
    display.addEventListener("click", () => setZoom(zoom === 1 ? 1.5 : 1));
    svgDisplay?.addEventListener("click", () => setZoom(zoom === 1 ? 1.5 : 1));
    imagePreview.addEventListener("keydown", (event) => {
      if (event.key === "+" || event.key === "=") { event.preventDefault(); setZoom(zoom + 0.25); }
      else if (event.key === "-" || event.key === "_") { event.preventDefault(); setZoom(zoom - 0.25); }
      else if (event.key === "0") { event.preventDefault(); setZoom(1); }
    });

    for (const fig of diagramBlocks) {
      const btn = fig.querySelector(".diagram-enlarge-btn");
      if (!btn) continue;
      btn.addEventListener("click", () => {
        opener = btn;
        const cap = fig.querySelector("figcaption")?.textContent.trim() || `${fig.dataset.diagram || "Diagram"} preview`;
        if (titleEl) titleEl.textContent = "Diagram preview";
        if (captionEl) captionEl.textContent = cap;
        const svg = fig.querySelector("svg");
        const canvas = fig.querySelector("canvas");
        if (svg && svgDisplay) {
          display.hidden = true;
          display.removeAttribute("src");
          svgDisplay.hidden = false;
          const clone = svg.cloneNode(true);
          clone.removeAttribute("height");
          clone.style.width = "min(56rem, 86vw)";
          clone.style.height = "auto";
          svgDisplay.replaceChildren(clone);
        } else if (canvas) {
          if (svgDisplay) { svgDisplay.hidden = true; svgDisplay.replaceChildren(); }
          display.hidden = false;
          display.src = canvas.toDataURL("image/png");
          display.alt = cap;
        } else {
          return;
        }
        setZoom(1);
        imagePreview.showModal();
      });
    }

    for (const image of document.querySelectorAll(".article-body img")) {
      if (!image.alt || image.closest("a, button, .diagram-block")) continue;
      const frame = document.createElement("span");
      frame.className = "enlargeable-image";
      const collapsedNote = document.createElement("span");
      collapsedNote.className = "image-collapsed-note";
      collapsedNote.hidden = true;
      collapsedNote.textContent = "Image collapsed: " + image.alt;

      const controls = document.createElement("span");
      controls.className = "image-controls";

      const enlargeBtn = document.createElement("button");
      enlargeBtn.type = "button";
      enlargeBtn.className = "image-expand";
      enlargeBtn.textContent = "Enlarge image";

      const collapseBtn = document.createElement("button");
      collapseBtn.type = "button";
      collapseBtn.className = "image-collapse-toggle";
      collapseBtn.setAttribute("aria-expanded", "true");
      collapseBtn.textContent = "Collapse image";

      image.before(frame);
      controls.append(enlargeBtn, collapseBtn);
      frame.append(image, collapsedNote, controls);

      function setCollapsed(collapsed) {
        image.hidden = collapsed;
        collapsedNote.hidden = !collapsed;
        frame.classList.toggle("is-collapsed", collapsed);
        collapseBtn.setAttribute("aria-expanded", String(!collapsed));
        collapseBtn.textContent = collapsed ? "Expand image" : "Collapse image";
        enlargeBtn.hidden = collapsed;
      }
      imageToggles.push({ setCollapsed, isCollapsed: () => image.hidden });

      enlargeBtn.addEventListener("click", () => {
        opener = enlargeBtn;
        if (titleEl) titleEl.textContent = "Image preview";
        if (svgDisplay) { svgDisplay.hidden = true; svgDisplay.replaceChildren(); }
        display.hidden = false;
        display.src = image.currentSrc || image.src;
        display.alt = image.alt;
        if (captionEl) captionEl.textContent = image.alt;
        setZoom(1);
        imagePreview.showModal();
      });

      collapseBtn.addEventListener("click", () => {
        setCollapsed(!image.hidden);
        if (bulkImagesBtn) {
          const allCollapsed = imageToggles.every((item) => item.isCollapsed());
          bulkImagesBtn.setAttribute("aria-expanded", String(!allCollapsed));
          bulkImagesBtn.querySelector("span:last-child").textContent = allCollapsed ? "Expand images" : "Collapse images";
        }
      });
    }
    if (bulkImagesBtn && imageToggles.length) {
      bulkImagesBtn.hidden = false;
      bulkImagesBtn.addEventListener("click", () => {
        const collapseAll = bulkImagesBtn.getAttribute("aria-expanded") !== "false";
        for (const item of imageToggles) item.setCollapsed(collapseAll);
        bulkImagesBtn.setAttribute("aria-expanded", String(!collapseAll));
        bulkImagesBtn.querySelector("span:last-child").textContent = collapseAll ? "Expand images" : "Collapse images";
      });
    }
    imagePreview.addEventListener("click", (event) => {
      if (event.target === imagePreview) imagePreview.close();
    });
    imagePreview.addEventListener("close", () => {
      setZoom(1);
      opener?.focus();
    });
  }

  /* ---- Click Heading Anchor to Copy Section Link ---- */
  if (navigator.clipboard) {
    const toolStatus = document.querySelector(".article-tools-status");
    for (const anchor of document.querySelectorAll(".article-body a.anchor[href^='#']")) {
      anchor.addEventListener("click", async () => {
        const targetUrl = new URL(anchor.getAttribute("href"), location.href).href;
        try {
          await navigator.clipboard.writeText(targetUrl);
          if (toolStatus) {
            toolStatus.textContent = "Section link copied";
            toolStatus.hidden = false;
          }
        } catch {}
      });
    }
  }

  /* ---- Reading Progress Bar ---- */
  const progressBar = document.querySelector(".reading-progress-bar");
  const articleBody = document.querySelector(".article-body");
  if (progressBar && articleBody) {
    let pFrame;
    const updateProgress = () => {
      const rect = articleBody.getBoundingClientRect();
      const total = Math.max(1, articleBody.offsetHeight - window.innerHeight * 0.6);
      const passed = Math.min(total, Math.max(0, -rect.top + 80));
      progressBar.style.transform = `scaleX(${passed / total})`;
    };
    addEventListener("scroll", () => {
      cancelAnimationFrame(pFrame);
      pFrame = requestAnimationFrame(updateProgress);
    }, { passive: true });
    updateProgress();
  }

  /* ---- Keyboard Shortcuts Help Dialog (?) & Reading View Shortcut (R) ---- */
  const shortcutsDialog = document.querySelector(".shortcuts-dialog");
  if (shortcutsDialog?.showModal) {
    let sOpener;
    shortcutsDialog.querySelector(".shortcuts-close")?.addEventListener("click", () => shortcutsDialog.close());
    shortcutsDialog.addEventListener("click", (event) => {
      if (event.target === shortcutsDialog) shortcutsDialog.close();
    });
    shortcutsDialog.addEventListener("close", () => sOpener?.focus());
    document.addEventListener("keydown", (event) => {
      if (event.defaultPrevented || event.repeat || event.isComposing) return;
      if (event.target.closest("input, textarea, select, [contenteditable]")) return;
      if (event.key === "?" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        if (shortcutsDialog.open) shortcutsDialog.close();
        else { sOpener = document.activeElement; shortcutsDialog.showModal(); }
      } else if (event.key.toLowerCase() === "r" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const readingBtn = document.querySelector("[data-reading-view]");
        if (readingBtn) { event.preventDefault(); readingBtn.click(); }
      } else if (event.key === "[" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const prev = document.querySelector(".page-link-prev");
        if (prev?.href) { event.preventDefault(); location.href = prev.href; }
      } else if (event.key === "]" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const next = document.querySelector(".page-link-next");
        if (next?.href) { event.preventDefault(); location.href = next.href; }
      }
    });
  }

  /* ---- Instant Search Modal (Ctrl+K / /) & Global Search Shortcuts ---- */
  const searchDialog = document.querySelector(".search-dialog");
  const headerSearchLink = document.querySelector(".site-search");
  const normalize = (value) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const tokenize = (text) => normalize(text).match(/[\p{L}\p{N}]+/gu) || [];
  let quickIndex;
  let quickSpelling;

  function loadQuickIndex() {
    if (!searchDialog) return Promise.resolve([]);
    quickIndex ??= fetch(searchDialog.dataset.index).then((response) => {
      if (!response.ok) throw new Error("Search index unavailable");
      return response.json();
    }).then((pages) => pages.map((page) => ({
      ...page,
      component: page.component || page.context.split(" / ")[0],
      titleKey: normalize(page.title),
      bodyKey: normalize(page.text || ""),
      contextKey: normalize(page.context || ""),
      headings: (page.headings || []).map((heading) => ({ ...heading, key: normalize(heading.title) })),
      headingText: (page.headings || []).map(({ title }) => title).join(" "),
    }))).then((pages) => {
      if (typeof MiniSearch === "function") {
        quickSpelling = new MiniSearch({ fields: ["title", "headingText"], idField: "url", tokenize, processTerm: normalize });
        quickSpelling.addAll([...new Map(pages.map((page) => [page.url, page])).values()]);
      }
      return pages;
    }).catch((error) => {
      quickIndex = undefined;
      quickSpelling = undefined;
      throw error;
    });
    return quickIndex;
  }

  if (searchDialog?.showModal) {
    const qInput = searchDialog.querySelector("#quick-search-input");
    const qComp = searchDialog.querySelector("#quick-search-component");
    const qStatus = searchDialog.querySelector(".quick-search-status");
    const qResults = searchDialog.querySelector(".quick-search-results");
    const qFullLink = searchDialog.querySelector(".quick-search-full");
    const qClose = searchDialog.querySelector(".quick-search-close");
    let qTimer;
    let qOpener;

    async function runQuickSearch() {
      const query = qInput.value.trim();
      const scope = qComp.value;
      const fullURL = new URL(searchDialog.dataset.searchUrl, location.href);
      if (query) fullURL.searchParams.set("q", query);
      if (scope) fullURL.searchParams.set("component", scope);
      qFullLink.href = fullURL.href;
      qResults.replaceChildren();
      if (!query) {
        qStatus.textContent = "Type to search across all docs";
        return;
      }
      const words = [...new Set(tokenize(query))];
      if (!words.length) {
        qStatus.textContent = "Enter at least one letter or number.";
        return;
      }
      qStatus.textContent = "Searching…";
      try {
        const pages = await loadQuickIndex();
        const scoped = pages.filter((page) => !scope || page.component === scope);
        const phrase = words.join(" ");
        let matches = scoped.map((page) => {
          let rank = page.titleKey === phrase ? 45 : page.titleKey.includes(phrase) ? 22 : 0;
          const heading = page.headings.find(({ key }) => words.every((w) => key.includes(w)));
          if (heading) rank += 10;
          for (const word of words) {
            if (page.titleKey.includes(word)) rank += 12;
            else if (page.headings.some(({ key }) => key.includes(word))) rank += 7;
            else if (page.contextKey.includes(word)) rank += 4;
            else if (page.bodyKey.includes(word)) rank += 2;
            else return null;
          }
          return { page, rank, heading };
        }).filter(Boolean).sort((a, b) => b.rank - a.rank || a.page.title.localeCompare(b.page.title));

        let approx = false;
        if (!matches.length && quickSpelling) {
          const byURL = new Map(scoped.map((page) => [page.url, page]));
          matches = quickSpelling.search(phrase, {
            combineWith: "AND",
            boost: { title: 2 },
            fuzzy: (word) => word.length >= 8 ? 2 : word.length >= 4 ? 1 : false,
            filter: (m) => byURL.has(m.id),
          }).map(({ id }) => ({ page: byURL.get(id) }));
          approx = matches.length > 0;
        }
        if (!matches.length) {
          qStatus.textContent = "No matching pages found.";
          return;
        }
        const top = matches.slice(0, 8);
        qStatus.textContent = (approx ? "Similar spelling: " : "") + matches.length + (matches.length === 1 ? " result" : " results");
        for (const { page, heading } of top) {
          const li = document.createElement("li");
          const link = document.createElement("a");
          link.className = "quick-result-link";
          link.href = heading ? `${page.url}#${heading.id}` : page.url;
          const titleSpan = document.createElement("strong");
          titleSpan.textContent = heading ? `${page.title} — ${heading.title}` : page.title;
          const metaSpan = document.createElement("span");
          metaSpan.className = "quick-result-meta";
          metaSpan.textContent = page.context || page.component;
          link.append(titleSpan, metaSpan);
          li.append(link);
          qResults.append(li);
        }
      } catch {
        qStatus.textContent = "Search index unavailable. Open the full search page.";
      }
    }

    function openQuickSearch(opener) {
      qOpener = opener || document.activeElement;
      searchDialog.showModal();
      qInput.focus();
      loadQuickIndex().catch(() => {});
    }

    if (headerSearchLink) {
      headerSearchLink.addEventListener("click", (event) => {
        if (document.querySelector(".search")) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openQuickSearch(headerSearchLink);
      });
    }
    qClose?.addEventListener("click", () => searchDialog.close());
    searchDialog.addEventListener("click", (event) => {
      if (event.target === searchDialog) searchDialog.close();
    });
    searchDialog.addEventListener("close", () => qOpener?.focus());
    qInput.addEventListener("input", () => {
      clearTimeout(qTimer);
      qTimer = setTimeout(runQuickSearch, 120);
    });
    qComp.addEventListener("change", runQuickSearch);
    searchDialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        searchDialog.close();
        return;
      }
      const links = [...qResults.querySelectorAll("a")];
      if (event.target === qInput && event.key === "ArrowDown" && links.length) {
        event.preventDefault();
        links[0].focus();
      } else if (event.target === qInput && event.key === "Enter" && links.length) {
        event.preventDefault();
        location.assign(links[0].href);
      } else {
        const idx = links.indexOf(event.target);
        if (idx >= 0 && event.key === "ArrowDown") {
          event.preventDefault();
          links[Math.min(idx + 1, links.length - 1)].focus();
        } else if (idx >= 0 && event.key === "ArrowUp") {
          event.preventDefault();
          if (idx === 0) qInput.focus();
          else links[idx - 1].focus();
        }
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.defaultPrevented || event.repeat || event.isComposing) return;
      if (event.target.closest("input, textarea, select, [contenteditable]")) return;
      const isCtrlK = event.code === "KeyK" && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
      const isSlash = event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey;
      if (isCtrlK || isSlash) {
        event.preventDefault();
        const pageQuery = document.querySelector("#query");
        if (pageQuery) pageQuery.focus();
        else openQuickSearch(document.activeElement);
      }
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.repeat || event.isComposing) return;
    const shortcut = event.code === "KeyK" && event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey;
    if (!shortcut || event.target.closest("input, textarea, select, [contenteditable]")) return;
    if (!headerSearchLink) return;
    event.preventDefault();
    const field = document.querySelector("#query");
    if (field) field.focus();
    else {
      const url = new URL(headerSearchLink.href);
      url.searchParams.set("focus", "");
      location.assign(url.href);
    }
  });

  /* ---- DITA Conditional Profiling Switcher & Badges ---- */
  const condAxes = ["platform", "audience", "product", "edition", "delivery", "otherprops"];
  const condElements = [...document.querySelectorAll(
    condAxes.map((a) => `.article-body [data-cond-${a}]`).join(", ")
  )];
  const profileBar = document.querySelector(".profile-bar");
  if (condElements.length && profileBar) {
    const axisValues = new Map();
    for (const el of condElements) {
      if (el.dataset.ditavalFlag && !el.querySelector(":scope > .ditaval-flag-pill")) {
        const flagPill = document.createElement("span");
        flagPill.className = "ditaval-flag-pill";
        flagPill.textContent = el.dataset.ditavalFlag;
        el.prepend(flagPill);
      }
      if (el.dataset.condBadges && !el.querySelector(":scope > .dita-cond-badges, td.content > .dita-cond-badges")) {
        const badges = document.createElement("span");
        badges.className = "dita-cond-badges";
        for (const pair of el.dataset.condBadges.split(",")) {
          const badge = document.createElement("span");
          badge.className = "dita-cond-badge";
          badge.textContent = pair.replace(":", ": ");
          badges.append(badge);
        }
        const host = el.classList.contains("admonitionblock") ? (el.querySelector("td.content") || el) : el;
        host.prepend(badges);
      }
      for (const axis of condAxes) {
        const raw = el.getAttribute(`data-cond-${axis}`);
        if (!raw) continue;
        if (!axisValues.has(axis)) axisValues.set(axis, new Set());
        for (const val of raw.split(/\s+/).filter(Boolean)) axisValues.get(axis).add(val);
      }
    }

    if (axisValues.size) {
      const state = {};
      const statusMsg = document.createElement("span");
      statusMsg.className = "profile-status";
      statusMsg.setAttribute("role", "status");

      const title = document.createElement("span");
      title.className = "profile-bar-label";
      title.textContent = "Filter view:";
      profileBar.append(title);

      const applyFilters = () => {
        for (const el of condElements) {
          let visible = true;
          for (const [axis, selected] of Object.entries(state)) {
            if (!selected || selected === "all") continue;
            const raw = el.getAttribute(`data-cond-${axis}`);
            if (!raw) continue;
            const vals = raw.split(/\s+/).filter(Boolean);
            if (!vals.includes(selected)) { visible = false; break; }
          }
          el.hidden = !visible;
        }
        for (const tocLink of document.querySelectorAll("#TableOfContents a")) {
          const targetId = decodeURIComponent((tocLink.hash || "").slice(1));
          const heading = targetId && document.getElementById(targetId);
          const sect = heading?.closest(".sect1, .sect2, .sect3, [data-cond-platform], [data-cond-audience], [data-cond-product], [data-cond-edition]");
          if (tocLink.parentElement) tocLink.parentElement.hidden = Boolean(sect?.hidden);
        }
      };

      for (const [axis, valSet] of axisValues.entries()) {
        const group = document.createElement("div");
        group.className = "profile-axis-group";
        const label = document.createElement("label");
        const selectId = `profile-select-${axis}`;
        label.htmlFor = selectId;
        label.textContent = axis.charAt(0).toUpperCase() + axis.slice(1);
        const select = document.createElement("select");
        select.id = selectId;
        const allOpt = new Option("All", "all");
        select.append(allOpt);
        const vals = [...valSet].sort();
        for (const v of vals) {
          select.append(new Option(v.charAt(0).toUpperCase() + v.slice(1), v));
        }
        try {
          const saved = localStorage.getItem("docs-profile:" + axis);
          if (saved && vals.includes(saved)) select.value = saved;
        } catch {}
        state[axis] = select.value;
        select.addEventListener("change", () => {
          state[axis] = select.value;
          try { localStorage.setItem("docs-profile:" + axis, select.value); } catch {}
          applyFilters();
          statusMsg.textContent = select.value === "all" ? `Showing all ${axis} content` : `Filtered ${axis}: ${select.value}`;
        });
        group.append(label, select);
        profileBar.append(group);
      }
      profileBar.append(statusMsg);
      profileBar.hidden = false;
      applyFilters();
    }
  }

  /* ---- Right-hand Outline Scroll-Spy ---- */
  const outlineContainer = document.querySelector(".article-outline");
  const outline = [...document.querySelectorAll("#TableOfContents a")].map((link) => ({
    link,
    heading: document.getElementById(decodeURIComponent(link.hash.slice(1))),
  })).filter(({ heading }) => heading);
  if (!outline.length) return;
  let frame;
  let previous;
  function updateOutline(event) {
    let active = outline[0];
    for (const section of outline) {
      if (section.heading.getBoundingClientRect().top <= 148) active = section;
    }
    if (event?.type === "hashchange") active = outline.find(({ link }) => link.hash === location.hash) || active;
    if (active !== previous) {
      previous?.link.removeAttribute("aria-current");
      active.link.setAttribute("aria-current", "location");
      if (outlineContainer && !matchMedia("(max-width: 67rem)").matches) {
        const containerRect = outlineContainer.getBoundingClientRect();
        const itemRect = active.link.getBoundingClientRect();
        if (itemRect.top < containerRect.top + 36 || itemRect.bottom > containerRect.bottom - 20) {
          active.link.scrollIntoView({ block: "nearest" });
        }
      }
      previous = active;
    }
  }
  addEventListener("scroll", () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(updateOutline);
  }, { passive: true });
  addEventListener("hashchange", updateOutline);
  updateOutline();
})();
