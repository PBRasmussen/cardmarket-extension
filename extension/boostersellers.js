// Cardmarket Listing Filter — sellers worth combining an order with (sealed product pages)
// "Also among the cheapest for 3 other products": sellers in the 5 cheapest, with enough
// stock for the quantity you're buying, for products other than this page's. Same rule as
// "Sellers in the top 5 for several boosters" in mtg-tools (boosters/js/sellers.js), using
// that app's published price data. Prices a week or more old are replaced by reading the
// boosters' Cardmarket pages: every booster page you open is saved, a few stale ones are
// refreshed per visit, and "Update all now" does the rest. Kept in this extension only.
// The finder only covers boosters; other sealed products join once you've opened their page.

(() => {
  const product = cmfSealedProduct();
  if (!product) return;
  // Boosters are known by their slug alone, other products by "Category/slug"
  const slug = cmfIsBooster(product.category) ? product.slug : `${product.category}/${product.slug}`;
  const categoryOf = s => (s.includes("/") ? s.split("/")[0] : "Boosters");
  const base = location.pathname.slice(0, location.pathname.search(/\/Products\//i)) + "/Products/";
  const pageUrl = s => {
    const c = categoryOf(s);
    return `${base}${s.includes("/") ? s : `Boosters/${s}`}${cmfHasLanguage(c) ? "?language=1" : ""}`;
  };
  const DATA = "https://pbrasmussen.github.io/mtg-tools/data/";
  const TOP_N = 5;

  const DAY = 86400000, STALE = 7 * DAY;
  const AUTO_PER_VISIT = 5;      // stale boosters refreshed quietly per booster page opened
  const GAP = 3000;              // pause between Cardmarket requests
  const PAUSE_AFTER_BLOCK = 6 * 60 * 60 * 1000;

  // Every product: slug → { name, at (when priced), tried, listings: [[seller, price incl. VAT, qty, countryId, vatAdded], …cheapest first] }
  // Starts from the finder's published data; anything newer that this extension has read
  // from Cardmarket itself (storage keys "bs:<slug>") replaces it, booster by booster.
  let books = new Map();
  let qty = { boosters: 1, others: 1 }, bySeller = new Map(), skipWords = [];

  async function load() {
    // Without the finder's data (site down), there's still whatever this extension has read itself
    const [[meta, sellers, boosters], stored] = await Promise.all([
      Promise.all(["meta", "sellers", "boosters"].map(async f => {
        const res = await fetch(`${DATA}${f}.json`, { credentials: "omit", referrerPolicy: "no-referrer" });
        if (!res.ok) throw new Error(`${f}: HTTP ${res.status}`);
        return res.json();
      })).catch(e => { console.warn("[cmf] booster finder data not loaded:", e.message); return [{}, [], []]; }),
      browser.storage.local.get(null)
    ]);
    const at = Date.parse(meta.updated) || 0;
    for (const [name, s, , , listings] of boosters)
      books.set(s, { name, at, tried: 0, listings: listings.map(([id, ...rest]) => [sellers[id], ...rest]) });
    const outdated = [];
    for (const [k, v] of Object.entries(stored)) {
      if (!k.startsWith("bs:")) continue;
      const s = k.slice(3), old = books.get(s);
      if (old && old.at >= v.at && old.at >= (v.tried || 0)) outdated.push(k);   // the finder has caught up
      else if (old && !v.listings) old.tried = v.tried;
      else if (v.listings && (!old || v.at > old.at)) books.set(s, { tried: 0, ...v, own: true });
    }
    if (outdated.length) browser.storage.local.remove(outdated);
    skipWords = stored.hideNonStandard === false ? []
      : (stored.nonStandardWords || "").split(",").map(w => w.trim().toLowerCase()).filter(Boolean);
  }

  const countryName = id => Object.keys(CMF_SHIP.countries).find(n => CMF_SHIP.countries[n] === id) || "";
  const isSkipped = (s, b) => !s.includes("/") && skipWords.some(w => b.name.toLowerCase().includes(w));   // non-standard ones you hide
  const isThisPage = s => s.toLowerCase() === slug.toLowerCase();

  // seller name → the other boosters they're among the TOP_N cheapest for
  function index() {
    bySeller = new Map();
    for (const [s, b] of books) {
      if (isThisPage(s) || isSkipped(s, b)) continue;
      const n = s.includes("/") ? qty.others : qty.boosters;
      const grams = cmfOrderGrams(categoryOf(s), cmfUnitGrams(categoryOf(s), s.split("/").pop()), n);
      b.listings
        .filter(([, price, stock, country, vat]) => stock >= n && cmfPostage(countryName(country), price, n, vat ? 1.2 : 1, grams) != null)
        .slice(0, TOP_N)
        .forEach(([seller, price, stock, , vat], i) => {
          if (!seller) return;
          if (!bySeller.has(seller)) bySeller.set(seller, []);
          bySeller.get(seller).push({ name: b.name, slug: s, at: b.at, price, stock, vat, rank: i + 1 });
        });
    }
    for (const items of bySeller.values()) items.sort((a, b) => a.price - b.price);
  }

  // ---------- reading fresh prices from Cardmarket ----------
  // A booster page's offers in the shape above, or null if there are none in pounds
  function readListings(doc) {
    const found = new Map();
    let pounds = false;
    for (const row of doc.querySelectorAll(".article-row")) {
      const m = [...row.querySelectorAll(".price-container, .color-primary")]
        .map(e => cmfPriceText(e).match(/£\s?\d[\d.,]*/)).find(Boolean);
      if (!m) continue;
      pounds = true;
      if (cmfCantBuy(row)) continue;
      const seller = [...row.querySelectorAll(".seller-name a, a[href*='/Users/']")].map(a => a.textContent.trim()).find(Boolean);
      const place = labels(row).map(l => (l.match(/location:\s*([^<]+)/i) || [])[1]).find(Boolean);
      const country = CMF_SHIP.countries[(place || "").trim()];
      if (!seller || !country) continue;
      const vat = cmfVatFactor(row);
      const price = Math.round(parseNumber(m[0]) * vat * 100) / 100;
      const stock = parseInt(row.querySelector(".item-count")?.textContent || "1", 10) || 1;
      const same = found.get(seller);   // several listings: copies added up, lowest price kept
      if (same) { same[2] += stock; if (price < same[1]) same[1] = price; }
      else found.set(seller, [seller, price, stock, country, vat > 1 ? 1 : 0]);
    }
    return pounds ? [...found.values()].sort((a, b) => a[1] - b[1]) : null;
  }

  function save(s, name, listings) {
    const b = { name, at: Date.now(), listings: listings.slice(0, 25) };
    books.set(s, { ...b, tried: 0, own: true });
    return browser.storage.local.set({ [`bs:${s}`]: b });
  }

  // Price history: the cheapest for one, incl. VAT and P&P (sealedprices.js)
  async function record(s, listings, partial) {
    const category = categoryOf(s), name = s.split("/").pop(), id = `${category}/${name}`;
    const { sealedWeights } = await browser.storage.local.get({ sealedWeights: {} });
    const grams = cmfOrderGrams(category, sealedWeights[id] || cmfUnitGrams(category, name), 1);
    const costs = listings.map(([, price, , country, vat]) => {
      const post = cmfPostage(countryName(country), price, 1, vat ? 1.2 : 1, grams);
      return post == null ? Infinity : price + post;
    });
    const each = Math.min(...costs);
    if (isFinite(each)) await cmfRecordPrice(id, each, grams, partial);
  }

  // "ok" | "failed" (skipped for now) | "blocked"
  async function refreshOne(s) {
    const b = books.get(s);
    const res = await fetch(pageUrl(s), { credentials: "include" });
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    if (cmfBlocked(res, doc)) return "blocked";
    const listings = res.ok ? readListings(doc) : null;
    if (listings) {
      await save(s, b.name, listings);
      await record(s, listings, doc.querySelectorAll(".article-row").length >= 50);
      return "ok";
    }
    // No offers to read: keep the old prices, and don't try this one again for a week
    b.tried = Date.now();
    await browser.storage.local.set({ [`bs:${s}`]: { at: b.at, tried: b.tried, ...(b.own ? { name: b.name, listings: b.listings } : {}) } });
    return "failed";
  }

  // Boosters priced a week or more ago: the ones listed on this page first, then the oldest
  function staleList() {
    const now = Date.now();
    const shown = new Set([...document.querySelectorAll(".article-row")].flatMap(r => (bySeller.get(sellerOf(r)) || []).map(x => x.slug)));
    return [...books].filter(([s, b]) => now - Math.max(b.at, b.tried) >= STALE && !isThisPage(s) && !isSkipped(s, b))
      .sort(([a, x], [b, y]) => shown.has(b) - shown.has(a) || x.at - y.at).map(([s]) => s);
  }

  let running = false, stop = false;
  async function refresh(limit, quiet) {
    if (running) {
      if (quiet) return;
      stop = true;   // the quiet refresh is under way: let it finish its current booster, then take over
      status("Starting…");
      while (running) await new Promise(r => setTimeout(r, 200));
    }
    const { bsRun = 0, bsBlocked = 0 } = await browser.storage.local.get({ bsRun: 0, bsBlocked: 0 });
    if (Date.now() - bsRun < GAP * 5) { if (!quiet) status("Already updating in another tab."); return; }
    if (quiet && Date.now() - bsBlocked < PAUSE_AFTER_BLOCK) return;
    running = true; stop = false;
    const todo = staleList().slice(0, limit);
    let failedInARow = 0, message = "";
    for (let i = 0; i < todo.length && !stop; i++) {
      if (!quiet) status(`Updating other products' prices: ${i + 1} of ${todo.length}. Keep this page open.`, "Stop", () => { stop = true; });
      await browser.storage.local.set({ bsRun: Date.now() });
      let r;
      try { r = await refreshOne(todo[i]); } catch { r = "failed"; }
      if (r === "blocked") {
        await browser.storage.local.set({ bsBlocked: Date.now() });
        message = "Cardmarket wants a human check, so updating has stopped. Reload the page, then carry on.";
        break;
      }
      failedInARow = r === "ok" ? 0 : failedInARow + 1;
      if (failedInARow >= 4) { message = "Couldn't read several products in a row, so updating has stopped."; break; }
      if (i % 5 === 4) { index(); addAll(true); }
      if (i < todo.length - 1 && !stop) await new Promise(r => setTimeout(r, GAP));
    }
    await browser.storage.local.set({ bsRun: 0 });
    running = false;
    index(); addAll(true);
    showStale(message);
  }

  // One line in the blue bar: how much is out of date, and a button to update it all
  function status(text, button, onclick) {
    const bar = document.getElementById("cmf-qtybar");
    if (!bar) return;
    let line = bar.querySelector(".cmf-bs-status");
    if (!line) { line = make("span", "cmf-qty-note cmf-bs-status"); bar.appendChild(line); }
    line.replaceChildren(text);
    if (button) { const b = make("button", "cmf-bchip", button); b.type = "button"; b.onclick = onclick; line.append(" ", b); }
  }
  function showStale(message = "") {
    const n = staleList().length;
    if (!n) { status(message); return; }
    status(`${message ? message + " " : ""}Prices for ${n} other product${n === 1 ? " is" : "s are"} a week or more old. A few update each time you open a sealed product page.`,
      `Update all now (about ${Math.max(1, Math.round(n * (GAP + 1000) / 60000))} min)`, () => refresh(Infinity, false));
  }

  const make = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  const shortDate = at => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const sellerOf = row => [...row.querySelectorAll(".seller-name a, a[href*='/Users/']")].map(a => a.textContent.trim()).find(Boolean) || "";

  function fillList(list, items) {
    for (const x of items) {
      const li = make("li");
      const a = make("a", null, x.name);
      a.href = pageUrl(x.slug);
      li.append(make("b", null, `£${x.price.toFixed(2)}`), x.vat ? " (incl. VAT) · " : " · ", a, ` · ${x.stock} in stock · #${x.rank} cheapest · ${shortDate(x.at)}`);
      list.appendChild(li);
    }
    list.appendChild(make("li", "cmf-bs-note", "Prices are from the dates shown, before P&P. Check them before you buy."));
  }

  function addTo(row, again) {
    const state = `${qty.boosters}/${qty.others}`;
    if (row.dataset.cmfBs === state && !again) return;
    const old = row.querySelector(".cmf-bs");
    if (row.dataset.cmfBs === state && old?.querySelector("ul")) return;   // being read: leave it alone
    row.dataset.cmfBs = state;
    old?.remove();
    const items = bySeller.get(sellerOf(row));
    if (!items) return;
    const box = make("div", "cmf-bs");
    const btn = make("button", null, `Also among the cheapest for ${items.length} other product${items.length === 1 ? "" : "s"} ▾`);
    btn.type = "button";
    btn.title = "One order means one lot of postage";
    btn.onclick = e => {
      e.preventDefault(); e.stopPropagation();
      const open = box.querySelector("ul");
      if (open) open.remove();
      else { const list = make("ul"); fillList(list, items); box.appendChild(list); }
    };
    box.appendChild(btn);
    (row.querySelector(".col-seller") || row).appendChild(box);
  }
  const addAll = again => document.querySelectorAll(".article-row").forEach(r => addTo(r, again));

  browser.storage.local.get({ boosterQty: 1, sealedQty: 1 }).then(async s => {
    qty = { boosters: Math.max(1, +s.boosterQty || 1), others: Math.max(1, +s.sealedQty || 1) };
    await load(); index();
    addAll();
    let t = null;
    new MutationObserver(muts => {
      if (muts.every(m => m.target.closest?.(".cmf-bs, #cmf-qtybar"))) return;
      clearTimeout(t); t = setTimeout(() => addAll(), 200);
    }).observe(document.body, { childList: true, subtree: true });
    browser.storage.onChanged.addListener((c, area) => {
      if (area !== "local" || !("boosterQty" in c || "sealedQty" in c)) return;
      if (c.boosterQty) qty.boosters = Math.max(1, +c.boosterQty.newValue || 1);
      if (c.sealedQty) qty.others = Math.max(1, +c.sealedQty.newValue || 1);
      index(); addAll(true);
    });
    showStale();

    // Once this page's own offers are all in: save them, then refresh a few stale boosters
    await new Promise(r => setTimeout(r, 4000));
    for (let i = 0; i < 60 && document.documentElement.dataset.cmfLoadingOffers; i++) await new Promise(r => setTimeout(r, 1000));
    if (!new URL(location.href).searchParams.get("sellerCountry")) {   // UK-only pages don't show everyone
      const known = [...books.keys()].find(isThisPage) || slug;
      const listings = readListings(document);
      // Any other filter in the address (condition, language…) would make the price misleading
      const filtered = [...new URL(location.href).searchParams].some(([k, v]) => !(k === "language" ? v === "1" : /^(isSigned|isAltered)$/.test(k) ? v === "N" : /^(amount|sortBy|mode)$/.test(k)));
      const more = document.getElementById("loadMoreButton");
      if (listings && !filtered) await record(product.category + "/" + product.slug, listings, !!more?.offsetParent);
      if (listings) await save(known, books.get(known)?.name || document.querySelector("h1")?.firstChild?.textContent.trim() || product.slug.replace(/-/g, " "), listings);
    }
    refresh(AUTO_PER_VISIT, true);
  });
})();
