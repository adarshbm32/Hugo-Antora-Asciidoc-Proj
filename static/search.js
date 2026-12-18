(() => {
  const form = document.querySelector(".search");
  const field = document.querySelector("#query");
  const component = document.querySelector("#search-component");
  const version = document.querySelector("#search-version");
  const topicFilter = document.querySelector("#search-topic");
  const status = document.querySelector("#search-status");
  const results = document.querySelector("#search-results");
  const browse = document.querySelector("#search-browse");
  const clear = document.querySelector(".search-clear");
  const more = document.querySelector(".search-more");
  const parameters = new URLSearchParams(location.search);
  const normalize = (value) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const tokenize = (text) => normalize(text).match(/[\p{L}\p{N}]+/gu) || [];
  const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let index;
  let spelling;
  let timer;
  let generation = 0;

  field.value = (parameters.get("q") || "").slice(0, 160).trim();
  component.value = parameters.get("component") || "";
  if (component.selectedIndex < 0) component.selectedIndex = 0;
  version.value = parameters.get("version") || "";
  if (version.selectedIndex < 0) version.selectedIndex = 0;
  if (topicFilter) {
    topicFilter.value = parameters.get("topic") || "";
    if (topicFilter.selectedIndex < 0) topicFilter.selectedIndex = 0;
  }

  function limitVersions() {
    for (const group of version.querySelectorAll("optgroup")) {
      group.disabled = Boolean(component.value && component.value !== group.label);
    }
    if (version.selectedOptions[0]?.parentElement.disabled) version.selectedIndex = 0;
  }
  limitVersions();

  function loadIndex() {
    index ??= fetch(form.dataset.index).then((response) => {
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
        spelling = new MiniSearch({ fields: ["title", "headingText"], idField: "url", tokenize,
          processTerm: normalize });
        spelling.addAll([...new Map(pages.map((page) => [page.url, page])).values()]);
      }
      return pages;
    }).catch((error) => {
      index = undefined;
      spelling = undefined;
      throw error;
    });
    return index;
  }

  function score(page, words, phrase) {
    let rank = page.titleKey === phrase ? 45 : page.titleKey.includes(phrase) ? 22 : 0;
    const matchingHeadings = page.headings.filter(({ key }) => words.some((word) => key.includes(word)));
    const exactHeading = page.headings.find(({ key }) => words.every((word) => key.includes(word)));
    if (exactHeading) rank += 12;
    else if (matchingHeadings.length) rank += 6;
    for (const word of words) {
      if (page.titleKey.includes(word)) rank += 12;
      else if (page.headings.some(({ key }) => key.includes(word))) rank += 7;
      else if (page.contextKey.includes(word)) rank += 4;
      else if (page.bodyKey.includes(word)) rank += 2;
      else return null;
    }
    return { page, rank, heading: exactHeading || matchingHeadings[0], extraHeadings: matchingHeadings.slice(0, 3) };
  }

  function highlight(element, text, words) {
    if (!words.length) {
      element.textContent = text;
      return;
    }
    const sortedWords = [...words].sort((a, b) => b.length - a.length).map(escapeRegExp);
    const expression = new RegExp(sortedWords.join("|"), "giu");
    let folded = "";
    let offset = 0;
    const starts = [];
    const ends = [];
    for (const character of text) {
      const key = normalize(character);
      folded += key;
      for (let idx = 0; idx < key.length; idx++) {
        starts.push(offset);
        ends.push(offset + character.length);
      }
      offset += character.length;
    }
    let from = 0;
    for (const match of folded.matchAll(expression)) {
      const start = starts[match.index];
      const end = ends[match.index + match[0].length - 1];
      if (end <= from) continue;
      element.append(text.slice(from, start));
      const mark = document.createElement("mark");
      mark.textContent = text.slice(Math.max(from, start), end);
      element.append(mark);
      from = end;
    }
    element.append(text.slice(from));
  }

  function findBestOffset(bodyKey, words, phrase) {
    if (phrase.length > 1) {
      const phraseIndex = bodyKey.indexOf(phrase);
      if (phraseIndex >= 0) return phraseIndex;
    }
    const orderedWords = [...words].sort((a, b) => b.length - a.length);
    for (const word of orderedWords) {
      const boundary = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRegExp(word)}`, "u");
      const match = boundary.exec(bodyKey);
      if (match) return match.index + (match[0].length - word.length);
    }
    const offsets = orderedWords.map((word) => bodyKey.indexOf(word)).filter((offset) => offset >= 0);
    return offsets.length ? Math.min(...offsets) : 0;
  }

  function excerpt(page, words, phrase) {
    if (!page.text) return "";
    const around = findBestOffset(page.bodyKey, words, phrase);
    let start = Math.max(0, around - 56);
    if (start > 0) {
      const nextSpace = page.text.indexOf(" ", start);
      if (nextSpace > 0 && nextSpace < around) start = nextSpace + 1;
    }
    let end = Math.min(page.text.length, start + 175);
    if (end < page.text.length) {
      const lastSpace = page.text.lastIndexOf(" ", end);
      if (lastSpace > start + 80) end = lastSpace;
    }
    return (start ? "…" : "") + page.text.slice(start, end).trim() + (end < page.text.length ? "…" : "");
  }

  function renderMatch({ page, heading, extraHeadings }, words, phrase) {
    const item = document.createElement("li");
    item.className = "search-result-card";
    const headRow = document.createElement("div");
    headRow.className = "result-head";
    const link = document.createElement("a");
    link.className = "result-link";
    link.href = page.url;
    highlight(link, page.title, words);
    headRow.append(link);

    if (page.component || page.versionTitle || page.topicType) {
      const badges = document.createElement("div");
      badges.className = "result-badges";
      if (page.topicType) {
        const tBadge = document.createElement("span");
        tBadge.className = `result-badge topic-type-pill topic-${page.topicType}`;
        tBadge.textContent = page.topicType.charAt(0).toUpperCase() + page.topicType.slice(1);
        badges.append(tBadge);
      }
      if (page.component) {
        const compBadge = document.createElement("span");
        compBadge.className = "result-badge";
        compBadge.textContent = page.component;
        badges.append(compBadge);
      }
      if (page.versionTitle) {
        const verBadge = document.createElement("span");
        verBadge.className = "result-badge result-badge-version";
        verBadge.textContent = page.versionTitle;
        badges.append(verBadge);
      }
      headRow.append(badges);
    }
    item.append(headRow);

    const context = page.context || page.component;
    if (context) {
      const path = document.createElement("p");
      path.className = "result-path";
      path.textContent = context;
      item.append(path);
    }
    const preview = excerpt(page, words, phrase);
    if (preview) {
      const summary = document.createElement("p");
      summary.className = "result-preview";
      highlight(summary, preview, words);
      item.append(summary);
    }
    if (heading) {
      const section = document.createElement("a");
      section.className = "result-section";
      section.href = page.url + "#" + heading.id;
      section.textContent = "Jump to " + heading.title;
      item.append(section);
    }
    if (extraHeadings && extraHeadings.length > 1) {
      const moreHeadings = document.createElement("div");
      moreHeadings.className = "result-subheadings";
      for (const sub of extraHeadings.slice(1)) {
        const chip = document.createElement("a");
        chip.className = "result-subheading-chip";
        chip.href = page.url + "#" + sub.id;
        chip.textContent = "# " + sub.title;
        moreHeadings.append(chip);
      }
      item.append(moreHeadings);
    }
    return item;
  }

  async function search() {
    const revision = ++generation;
    const query = field.value.trim();
    const scope = component.value;
    const release = version.value;
    const topicType = topicFilter ? topicFilter.value : "";
    const words = [...new Set(tokenize(query))];
    results.replaceChildren();
    more.hidden = true;
    more.onclick = null;
    browse.hidden = Boolean(query);
    clear.hidden = !query && !scope && !release && !topicType;
    status.textContent = "";
    if (!query) return;
    if (!words.length) {
      status.textContent = "Enter at least one letter or number.";
      return;
    }
    status.textContent = "Searching…";
    try {
      const pages = await loadIndex();
      if (revision !== generation) return;
      const scoped = pages.filter((page) => (!scope || page.component === scope)
        && (!release || page.version === release)
        && (!topicType || page.topicType === topicType));
      const phrase = words.join(" ");
      let matches = scoped.map((page) => score(page, words, phrase)).filter(Boolean)
        .sort((left, right) => right.rank - left.rank || left.page.title.localeCompare(right.page.title));
      let approximate = false;
      if (!matches.length && spelling) {
        const byURL = new Map(scoped.map((page) => [page.url, page]));
        matches = spelling.search(phrase, {
          combineWith: "AND",
          boost: { title: 2 },
          fuzzy: (word) => word.length >= 8 ? 2 : word.length >= 4 ? 1 : false,
          filter: (match) => byURL.has(match.id),
        }).map(({ id }) => ({ page: byURL.get(id) }));
        approximate = matches.length > 0;
      }
      if (!matches.length) {
        status.textContent = "No results. Try different search terms.";
        return;
      }
      let shown = 0;
      function showMore(focus = false) {
        const next = matches.slice(shown, shown + 30).map((match) => renderMatch(match, words, phrase));
        results.append(...next);
        shown += next.length;
        more.hidden = shown >= matches.length;
        const count = more.hidden
          ? matches.length + (matches.length === 1 ? " result" : " results")
          : "Showing " + shown + " of " + matches.length + " results";
        status.textContent = approximate ? count + " with similar spelling" : count;
        if (focus) next[0]?.querySelector(".result-link").focus();
      }
      showMore();
      more.onclick = () => showMore(true);
    } catch {
      if (revision === generation) status.textContent = "Search is unavailable. Try again or browse the documentation navigation.";
    }
  }

  function updateURL() {
    const url = new URL(location.href);
    url.searchParams.delete("focus");
    const pairs = [["component", component.value], ["version", version.value], ["q", field.value.trim()]];
    if (topicFilter) pairs.push(["topic", topicFilter.value]);
    for (const [key, value] of pairs) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    history.replaceState(null, "", url);
  }

  if (topicFilter) {
    topicFilter.addEventListener("change", () => {
      clearTimeout(timer);
      updateURL();
      search();
    });
  }

  field.addEventListener("input", () => {
    clearTimeout(timer);
    ++generation;
    timer = setTimeout(() => {
      updateURL();
      search();
    }, 160);
  });
  component.addEventListener("change", () => {
    clearTimeout(timer);
    limitVersions();
    updateURL();
    search();
  });
  version.addEventListener("change", () => {
    clearTimeout(timer);
    updateURL();
    search();
  });
  form.addEventListener("keydown", (event) => {
    if (event.target === field && event.key === "ArrowDown" && results.querySelector(".result-link")) {
      event.preventDefault();
      results.querySelector(".result-link").focus();
    }
  });
  results.addEventListener("keydown", (event) => {
    const links = [...results.querySelectorAll(".result-link")];
    const current = links.indexOf(event.target);
    if (event.key === "Escape") {
      event.preventDefault();
      field.focus();
    } else if (current >= 0 && ["ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      const next = event.key === "ArrowDown" ? current + 1 : current - 1;
      if (next < 0) field.focus();
      else links[Math.min(next, links.length - 1)].focus();
    }
  });
  if (parameters.has("focus")) {
    addEventListener("pageshow", () => requestAnimationFrame(() => field.focus()), { once: true });
  }
  search();
})();
