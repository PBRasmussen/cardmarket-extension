// Cardmarket Listing Filter — endless scroll
// When you near the bottom of an offers list, the next page is fetched
// and its rows are appended to the current table.

(() => {
  const ROW_SEL = ".article-row, [id^='articleRow']";
  let enabled = true, loading = false, done = false;
  let nextHref = null, page = 1, total = 1;
  let container = null, sentinel = null, io = null;
  const seen = new Set();

  function pageInfo(doc) {
    const m = (doc.body?.innerText || doc.body?.textContent || "").match(/Page\s+(\d+)\s+of\s+(\d+)/i);
    return m ? { page: +m[1], total: +m[2] } : null;
  }

  // Next-page URL from the pagination arrows, falling back to ?site=N+1
  function findNext(doc, baseUrl, curPage) {
    for (const a of doc.querySelectorAll("a[href]")) {
      const label = (a.getAttribute("aria-label") || "") + " " + (a.getAttribute("title") || "") + " " + a.innerHTML;
      const href = a.getAttribute("href");
      if (!href || href === "#" || href.startsWith("javascript")) continue;
      if (/next|chevron-right|arrow-right|›|»/i.test(label)) {
        const u = new URL(href, baseUrl);
        if (u.pathname === new URL(baseUrl).pathname) return u.toString();
      }
    }
    const u = new URL(baseUrl);
    u.searchParams.set("site", curPage + 1);
    return u.toString();
  }

  function setStatus(text, clickable) {
    sentinel.textContent = text;
    sentinel.classList.toggle("cmf-s-click", !!clickable);
  }

  async function loadNext() {
    if (!enabled || loading || done || !nextHref || document.documentElement.dataset.cmfMerged) return;
    if (page >= total) { finish(); return; }
    loading = true;
    setStatus(`Loading page ${page + 1} of ${total}…`);
    try {
      const res = await fetch(nextHref, { credentials: "include" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const doc = new DOMParser().parseFromString(await res.text(), "text/html");
      const rows = cmfFindResults(doc)?.rows || [];
      let added = 0;
      for (const r of rows) {
        const key = cmfRowKey(r);
        if (seen.has(key)) continue;
        seen.add(key);
        const copy = document.importNode(r, true);
        copy.classList.add("cmf-imported");   // Cardmarket's own scripts don't attach to copies
        container.appendChild(copy);
        added++;
      }
      const info = pageInfo(doc);
      page = info ? info.page : page + 1;
      if (info) total = info.total;
      if (!added) { finish(); return; }
      nextHref = findNext(doc, nextHref, page);
      loading = false;
      if (page >= total) finish();
      else {
        setStatus(`Page ${page} of ${total} loaded — scroll for more`);
        // If the screen still isn't full, keep going (after a short pause to be polite)
        setTimeout(() => { if (nearBottom()) loadNext(); }, 600);
      }
    } catch (e) {
      loading = false;
      setStatus(`Couldn't load the next page (${e.message}). Tap to retry.`, true);
    }
  }

  function nearBottom() {
    const r = sentinel.getBoundingClientRect();
    return r.top < innerHeight + 800;
  }

  function finish() {
    done = true; loading = false;
    setStatus(`All ${total} pages loaded`);
  }

  function init() {
    if (container) return;
    const res = cmfFindResults();   // offer rows, product rows or gallery cards
    if (!res) return;
    const info = pageInfo(document);
    if (!info || info.total <= info.page) return;
    ({ page, total } = info);
    container = res.container;
    res.rows.forEach(r => seen.add(cmfRowKey(r)));
    nextHref = findNext(document, location.href, page);

    sentinel = document.createElement("div");
    sentinel.id = "cmf-scroll";
    sentinel.addEventListener("click", () => { if (sentinel.classList.contains("cmf-s-click")) loadNext(); });
    container.after(sentinel);
    setStatus(`Page ${page} of ${total} — scroll for more`);

    io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) loadNext(); }, { rootMargin: "800px" });
    io.observe(sentinel);
  }

  // ---------- Wants only on a seller's Singles page ----------
  // Ask Cardmarket for this seller's offers matching each want list
  // (&idWantslist=ID), merge them and drop duplicates. Cardmarket does the
  // matching (set, language, condition…) and far fewer pages are needed.
  const SELLER_SINGLES = /\/Users\/[^/]+\/Offers\/Singles/i;

  async function fetchDoc(url) {
    const res = await fetch(url, { credentials: "include" });
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    if (cmfBlocked(res, doc)) throw Object.assign(new Error("blocked"), { blocked: true });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return doc;
  }
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const money = t => {
    const m = (t || "").match(/[£€$]\s?\d[\d.,]*\d|\d[\d.,]*\s?[£€$]/);
    if (!m) return Infinity;
    let v = m[0].replace(/[^\d.,]/g, "");
    const d = Math.max(v.lastIndexOf(","), v.lastIndexOf("."));
    if (d > -1 && v.length - d - 1 <= 2) v = v.slice(0, d).replace(/[.,]/g, "") + "." + v.slice(d + 1);
    return parseFloat(v.replace(/,/g, ""));
  };

  async function mergeWants(allLists) {
    // Empty want lists make Cardmarket ignore the filter and return everything
    const lists = allLists.filter(l => l.count !== 0);
    const baseHits = cmfHits(document);
    const first = document.querySelector(ROW_SEL);
    if (!first) return false;
    container = first.parentElement;
    document.documentElement.dataset.cmfMerged = "1";
    container.classList.add("cmf-merging");

    const status = document.createElement("div");
    status.id = "cmf-scroll";
    container.before(status);
    status.textContent = `Finding this seller's offers on your want lists… (0 of ${lists.length})`;

    const merged = new Map();
    let failed = 0, guarded = 0, blocked = false;
    const emptySkipped = allLists.length - lists.length;
    for (let i = 0; i < lists.length; i++) {
      status.textContent = `Finding this seller's offers on your want lists… (${i + 1} of ${lists.length})`;
      const u = new URL(location.href);
      u.hash = "";
      u.searchParams.delete("site");
      u.searchParams.set("idWantslist", lists[i].id);
      try {
        for (let page = 1, total = 1; page <= total && page <= 30; page++) {
          if (page > 1) u.searchParams.set("site", page);
          const doc = await fetchDoc(u.toString());
          // Safety net: if the "filtered" result is as big as the unfiltered page, the list was ignored
          if (page === 1 && cmfListIgnored(baseHits, cmfHits(doc))) { guarded++; break; }
          doc.querySelectorAll(ROW_SEL).forEach(r => {
            const key = r.id || r.textContent.trim().slice(0, 200);
            if (!merged.has(key)) merged.set(key, r);
          });
          const info = pageInfo(doc);
          total = info ? info.total : 1;
          await pause(300);
        }
      } catch (e) {
        failed++;
        if (e.blocked) { blocked = true; failed = lists.length - i; break; }   // stop asking
      }
    }

    // Nothing to show because of errors: leave the seller's own offers in place
    if (failed && !merged.size) {
      delete document.documentElement.dataset.cmfMerged;
      container.classList.remove("cmf-merging");
      status.textContent = (blocked ? "Cardmarket wants a human check, so your want lists couldn't be checked"
                                    : "Your want lists couldn't be loaded") +
        ". Showing only this page's offers for cards you want; reload to try again.";
      return true;
    }

    let rows = [...merged.values()];
    const sort = new URL(location.href).searchParams.get("sortBy") || "";
    const nameOf = r => (r.querySelector("a[href*='/Products/'], a[href*='/Cards/']")?.textContent || "").trim().toLowerCase();
    const priceOf = r => money(cmfPriceText(r.querySelector(".price-container, [class*='price']"))) * cmfVatFactor(r);
    if (/^name/i.test(sort)) rows.sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    if (/^price/i.test(sort)) rows.sort((a, b) => priceOf(a) - priceOf(b));
    if (/desc$/i.test(sort)) rows.reverse();

    document.querySelectorAll(ROW_SEL).forEach(r => r.remove());
    rows.forEach(r => { const c = document.importNode(r, true); c.classList.add("cmf-imported"); container.appendChild(c); });
    container.classList.remove("cmf-merging");
    const used = lists.length - guarded, skipped = emptySkipped + guarded;
    status.textContent = `${rows.length} offer${rows.length === 1 ? "" : "s"} matching your ${used} want list${used === 1 ? "" : "s"}` +
      (skipped ? ` · ${skipped} empty list${skipped === 1 ? "" : "s"} skipped` : "") +
      (failed ? ` (${failed} list${failed === 1 ? "" : "s"} couldn't be loaded)` : "");
    document.querySelectorAll(".pagination, [class*='pagination']").forEach(p => p.classList.add("cmf-hide-pager"));
    return true;
  }

  browser.storage.local.get({ endless: true, wantsOnly: false, wants: null }).then(async s => {
    const lists = s.wants?.listsInfo || [];
    if (s.wantsOnly && lists.length && SELLER_SINGLES.test(location.pathname)) {
      if (await mergeWants(lists)) return;   // everything is loaded: no endless scroll needed
    }
    enabled = s.endless;
    if (enabled) init();
  });
  browser.storage.onChanged.addListener((c, area) => {
    // Switching Wants only on a seller's Singles page: reload to rebuild the list
    if (area === "local" && "wantsOnly" in c && SELLER_SINGLES.test(location.pathname)) {
      const u = new URL(location.href);
      if (u.searchParams.has("idWantslist")) {   // drop a want-list filter left in the address
        u.searchParams.delete("idWantslist");
        u.searchParams.delete("site");
        location.href = u.toString();
      } else {
        location.reload();
      }
      return;
    }
    if (area === "local" && "endless" in c) {
      enabled = c.endless.newValue;
      if (enabled) { init(); if (sentinel && nearBottom()) loadNext(); }
    }
  });
})();
