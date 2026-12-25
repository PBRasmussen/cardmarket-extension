// Cardmarket Listing Filter — quantity & real P&P on sealed product pages
// On a sealed product's page (booster, box, bundle, deck…): pick how many you're buying.
// Each offer's P&P is worked out for that quantity (sealed.js, shipdata.js), VAT is
// included, and offers are sorted by the real price each.

(() => {
  const product = cmfSealedProduct();
  if (!product) return;
  const { category, slug } = product;
  const isBooster = cmfIsBooster(category);
  const NOUN = isBooster ? "booster" : "item";
  const QTY_KEY = isBooster ? "boosterQty" : "sealedQty";   // remembered separately
  const defaultGrams = cmfUnitGrams(category, slug);
  let unitGrams = defaultGrams, weights = {};               // your own corrections: "Category/slug" → grams
  const orderGrams = () => cmfOrderGrams(category, unitGrams, qty);

  // Seller filters use Cardmarket's own URL filters (language=1 → English,
  // sellerCountry=13 → United Kingdom), so they apply to every offer, not just loaded ones.
  // Always English; sellers from any country unless "UK only" is on (remembered).
  const LANG_EN = "1", UK_ID = "13";
  function wantedUrl(prefs) {
    const u = new URL(location.href);
    if (cmfHasLanguage(category)) u.searchParams.set("language", LANG_EN);
    if (prefs.boosterUK) u.searchParams.set("sellerCountry", UK_ID); else u.searchParams.delete("sellerCountry");
    return u;
  }

  const QTYS = isBooster ? [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 20, 24, 30, 36] : [1, 2, 3, 4, 5, 6, 8, 10, 12];
  let qty = 1;   // remembered between visits (storage: QTY_KEY)

  const money = t => {
    const m = (t || "").match(/[£€$]\s?\d[\d.,]*|\d[\d.,]*\s?[£€$]/);
    if (!m) return NaN;
    let v = m[0].replace(/[^\d.,]/g, "");
    const d = Math.max(v.lastIndexOf(","), v.lastIndexOf("."));
    if (d > -1 && v.length - d - 1 <= 2) v = v.slice(0, d).replace(/[.,]/g, "") + "." + v.slice(d + 1);
    else v = v.replace(/[.,]/g, "");
    return parseFloat(v);
  };

  function rowCountry(row) {
    for (const e of row.querySelectorAll("[aria-label],[data-bs-original-title],[title]")) {
      const t = e.getAttribute("aria-label") || e.getAttribute("data-bs-original-title") || e.getAttribute("title") || "";
      const m = t.match(/location:\s*([^<]+)/i);
      if (m) return m[1].trim();
    }
    // Filtered to one country (e.g. UK only), Cardmarket drops the location label: use the filter
    const sc = new URL(location.href).searchParams.get("sellerCountry");
    if (sc) return Object.keys(CMF_SHIP.countries).find(n => String(CMF_SHIP.countries[n]) === sc) || "";
    return "";
  }

  const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };

  // Weights are only known for up to 10 loose boosters; everything else is an estimate
  const approx = () => !isBooster || qty > 10;

  const rowSeller = row => (row.querySelector(".seller-name a, .seller-info a, a[href*='/Users/']")?.textContent || "").trim();
  const rowAvail = row => parseInt(row.querySelector(".item-count")?.textContent || "0", 10) || 0;

  // A seller can list the same booster more than once (e.g. 3 + 3 copies). For a row
  // without enough copies on its own, top up from that seller's cheapest other listings.
  // Returns { unit, extra } (average price per pack incl. VAT, packs taken from other
  // listings) or null if the seller can't supply `qty` in total.
  function plan(row) {
    const price = +row.dataset.cmfPrice;
    if (isNaN(price)) return null;
    const own = rowAvail(row);
    if (qty <= 1 || !own || own >= qty) return { unit: price, extra: 0 };
    const seller = rowSeller(row);
    if (!seller) return null;
    const others = [...document.querySelectorAll(".article-row")]
      .filter(r => r !== row && rowSeller(r) === seller && !isNaN(+r.dataset.cmfPrice) &&
                   !(typeof cmfCantBuy === "function" && cmfCantBuy(r)))
      .map(r => ({ price: +r.dataset.cmfPrice, avail: rowAvail(r) || 1 }))
      .sort((a, b) => a.price - b.price);
    let need = qty - own, cost = price * own;
    for (const o of others) {
      if (need <= 0) break;
      const take = Math.min(need, o.avail);
      cost += take * o.price; need -= take;
    }
    return need > 0 ? null : { unit: cost / qty, extra: qty - own };
  }

  let sortMode = "perpack";   // "perpack" (cheapest per pack incl. P&P) | "cardmarket"
  let rowCounter = 0;

  // Per-pack cost (price + share of postage) for the chosen quantity; null if no rate
  function perPack(row) {
    if (typeof cmfCantBuy === "function" && cmfCantBuy(row)) return null;   // can't be bought: sort last
    const p = plan(row);
    if (!p) return null;
    const post = cmfPostage(rowCountry(row), p.unit, qty, +row.dataset.cmfVat || 1, orderGrams());
    return post == null ? null : p.unit + post / qty;
  }

  // A P&P line under each copy of the price, for rows where Cardmarket shows none
  function ownPpSpans(row) {
    const have = [...row.querySelectorAll(".cmf-pp .ms-1")];
    if (have.length) return have;
    return [...row.querySelectorAll(".color-primary")].filter(e => !isNaN(money(cmfPriceText(e)))).map(e => {
      const line = document.createElement("div");
      line.className = "cmf-pp small text-muted fst-italic text-end";
      const span = document.createElement("span");
      span.className = "ms-1";
      line.appendChild(span);
      e.parentElement.after(line);
      return span;
    });
  }

  function processRow(row) {
    if (!row.dataset.cmfIdx) row.dataset.cmfIdx = ++rowCounter;   // Cardmarket's own order
    // Rows hold desktop and mobile copies of the price / P&P: update both
    let ppSpans = [...row.querySelectorAll(".fonticon-shipping-methods")]
      .map(i => i.parentElement?.querySelector(".ms-1") || i.nextElementSibling).filter(Boolean);
    if (!ppSpans.length) ppSpans = ownPpSpans(row);   // this kind of page shows no P&P: add our own line
    if (!ppSpans.length) return;
    // Some rows have other highlighted bits before the price: take the first one holding money,
    // and try again next time rather than remembering a failure
    if (!row.dataset.cmfPrice || row.dataset.cmfPrice === "NaN") {
      const p = [...row.querySelectorAll(".price-container, .color-primary")].map(e => money(cmfPriceText(e))).find(v => !isNaN(v));
      // Price as you'd pay it: add the VAT some EU sellers charge on top
      const vat = cmfVatFactor(row);
      row.dataset.cmfVat = String(vat);
      row.dataset.cmfPrice = String(p == null ? NaN : Math.round(p * vat * 100) / 100);
      if (!row.dataset.cmfPp1) row.dataset.cmfPp1 = String(money(ppSpans[0].textContent));
    }
    const pp1 = +row.dataset.cmfPp1, vat = +row.dataset.cmfVat || 1;
    const p = plan(row);
    row.classList.toggle("cmf-qty-short", qty > 1 && rowAvail(row) > 0 && !isNaN(+row.dataset.cmfPrice) && !p);
    if (!p) return;
    const price = p.unit;

    // Cardmarket's list P&P isn't the real cost (e.g. £1.88 shown, £21.69 charged),
    // so the real postage is shown for 1 as well
    const sym = ((ppSpans[0].textContent + row.textContent).match(/[£€$]/) || ["£"])[0];
    const fmt = v => `${sym}${v.toFixed(2)}`;
    const post = cmfPostage(rowCountry(row), price, qty, vat, orderGrams());
    const ap = approx() ? "≈" : "";
    const notes = [vat > 1 ? `incl. ${Math.round((vat - 1) * 100)}% VAT on both` : "",
                   p.extra ? `${p.extra} of them from their other listing(s)` : ""].filter(Boolean).join(", ");
    for (const s of ppSpans) {
      if (post == null) { setText(s, `${isNaN(pp1) ? "" : fmt(pp1) + " · "}no postage rate for ${qty}`); continue; }
      setText(s, qty === 1 ? `${ap}${fmt(post)} P&P` : `${ap}${fmt(post / qty)} P&P each (${ap}${fmt(post)} for ${qty})`);
      let each = s.parentElement.querySelector(".cmf-each");
      if (!each) { each = document.createElement("span"); each.className = "cmf-each"; s.parentElement.appendChild(each); }
      setText(each, `${ap}${fmt(price + post / qty)} per ${NOUN} incl. P&P${notes ? ` (${notes})` : ""}`);
    }
  }

  // Re-order the rows; only touches the page if the order actually changes
  function sortRows() {
    const rows = [...document.querySelectorAll(".article-row")];
    if (!rows.length) return;
    const container = rows[0].parentElement;
    const key = r => sortMode === "perpack" ? (perPack(r) ?? Infinity) : 0;
    const sorted = [...rows].sort((a, b) => (key(a) - key(b)) || (+a.dataset.cmfIdx - +b.dataset.cmfIdx));
    const current = [...container.children].filter(c => rows.includes(c));
    if (current.some((r, i) => r !== sorted[i])) {
      const anchor = current[current.length - 1].nextSibling;   // keep anything after the rows (e.g. Load more) in place
      sorted.forEach(r => container.insertBefore(r, anchor));
    }
  }

  let target = 0;   // your target for one, incl. P&P (sealedprices.js)
  const paintTargets = () => document.querySelectorAll(".article-row").forEach(r => {
    const each = perPack(r);
    r.classList.toggle("cmf-tgt-hit", target > 0 && each != null && each <= target);
  });
  const processAll = () => { document.querySelectorAll(".article-row").forEach(processRow); sortRows(); paintTargets(); };

  function paintNote(extra) {
    const note = document.querySelector("#cmf-qtybar .cmf-qty-note:not(.cmf-bs-status)");
    if (!note) return;
    const n = document.querySelectorAll(".article-row:not(.cmf-qty-short)").length;
    const order = sortMode === "perpack" ? `cheapest per ${NOUN} incl. P&P` : "Cardmarket's order";
    note.textContent = extra || `${n} offer${n === 1 ? "" : "s"}${qty > 1 ? ` with ${qty}+ available (a seller's listings combined)` : ""} · sorted by ${order} · real P&P for ${qty} to the UK (postage data ${CMF_SHIP.updated})` +
      (approx() ? ` · ≈ based on an estimated weight of ${orderGrams() >= 1000 ? (orderGrams() / 1000).toFixed(1) + " kg" : orderGrams() + " g"}` : "");
  }

  // Cheapest-per-pack needs every offer, so keep pressing Cardmarket's own
  // "Load more" until it's gone (politely, one page at a time)
  let loadingAll = false;
  const loadMoreBtn = () => {
    // The real button is #loadMoreButton inside a #loadMore block (prefer the button)
    const b = document.getElementById("loadMoreButton") || document.querySelector("button[id*='loadMore' i]");
    return b && !b.disabled && b.offsetParent ? b : null;
  };
  async function loadAll() {
    if (loadingAll) return;
    loadingAll = true;
    document.documentElement.dataset.cmfLoadingOffers = "1";   // boostersellers.js waits for this
    for (let i = 0; i < 40; i++) {
      const btn = loadMoreBtn();
      if (!btn) break;
      const before = document.querySelectorAll(".article-row").length;
      paintNote(`Loading every offer so the cheapest comes first… (${before} so far)`);
      btn.click();
      for (let w = 0; w < 40 && document.querySelectorAll(".article-row").length === before; w++) await new Promise(r => setTimeout(r, 150));
      if (document.querySelectorAll(".article-row").length === before) break;   // nothing new came in
      await new Promise(r => setTimeout(r, 400));
    }
    loadingAll = false;
    delete document.documentElement.dataset.cmfLoadingOffers;
    processAll();
    paintNote();
  }
  // In Cardmarket's order, only top up when a big quantity leaves too few sellers
  let autoLoads = 0;
  function loadMoreIfShort() {
    if (sortMode === "perpack") { loadAll(); return; }
    if (qty <= 1 || autoLoads >= 6) return;
    const visible = document.querySelectorAll(".article-row:not(.cmf-qty-short)").length;
    const btn = loadMoreBtn();
    if (visible < 10 && btn) { autoLoads++; btn.click(); }
  }

  function buildBar() {
    if (document.getElementById("cmf-qtybar")) return;
    const firstRow = document.querySelector(".article-row");
    if (!firstRow) return;
    const bar = document.createElement("div");
    bar.id = "cmf-qtybar";
    bar.innerHTML = `<button type="button" class="cmf-bchip cmf-uk"></button>
      <label>Buying <select class="cmf-qty"></select> <span class="cmf-noun"></span></label>
      <label>Sort <select class="cmf-sort"><option value="perpack">Cheapest per item</option><option value="cardmarket">Cardmarket's order</option></select></label>
      <label class="cmf-wt-label" title="Estimated weight of one, used for the postage. Correct it if you know better; clear it to go back to the estimate.">Weight <input type="number" class="cmf-wt" min="1" step="10" inputmode="numeric"> g each</label>
      <span class="cmf-qty-note"></span>`;
    bar.querySelector(".cmf-noun").textContent = `${NOUN}(s)`;
    if (isBooster) {   // loose boosters' weights are known
      bar.querySelector(".cmf-sort option").textContent = "Cheapest per pack";
      bar.querySelector(".cmf-wt-label").remove();
    }
    const wt = bar.querySelector(".cmf-wt");
    if (wt) {
      wt.value = unitGrams;
      wt.onchange = () => {
        const g = parseInt(wt.value, 10), key = `${category}/${slug}`;
        if (g > 0 && g !== defaultGrams) weights[key] = g; else delete weights[key];
        unitGrams = weights[key] || defaultGrams;
        wt.value = unitGrams;
        browser.storage.local.set({ sealedWeights: weights });
        processAll();
        paintNote();
      };
    }
    const sel = bar.querySelector(".cmf-qty");
    const opts = QTYS.includes(qty) ? QTYS : [...QTYS, qty].sort((a, b) => a - b);
    opts.forEach(n => { const o = document.createElement("option"); o.value = n; o.textContent = n; sel.appendChild(o); });
    sel.value = qty;
    sel.onchange = () => {
      qty = +sel.value;
      browser.storage.local.set({ [QTY_KEY]: qty });
      processAll();
      paintNote();
      loadMoreIfShort();
    };
    const sortSel = bar.querySelector(".cmf-sort");
    sortSel.value = sortMode;
    sortSel.onchange = () => {
      sortMode = sortSel.value;
      browser.storage.local.set({ boosterSort: sortMode });
      processAll();
      paintNote();
      loadMoreIfShort();
    };
    const ukBtn = bar.querySelector(".cmf-uk");
    ukBtn.textContent = `Sellers: ${prefs.boosterUK ? "UK only" : "Any country"}`;
    ukBtn.classList.toggle("cmf-on", !!prefs.boosterUK);
    const go = async change => {
      Object.assign(prefs, change);
      await browser.storage.local.set(change);
      location.href = wantedUrl(prefs).toString();
    };
    ukBtn.onclick = () => go({ boosterUK: !prefs.boosterUK });
    const table = firstRow.parentElement.closest("table, .table, [class*='table']") || firstRow.parentElement;
    table.before(bar);
    paintNote();
  }

  let t = null;
  let prefs = { boosterUK: false };
  browser.storage.local.get({ [QTY_KEY]: 1, boosterSort: "perpack", boosterUK: false, sealedWeights: {}, sealedTargets: {} }).then(st => {
    prefs = { boosterUK: st.boosterUK };
    // Apply the remembered seller filters (one reload if the address doesn't match yet)
    const want = wantedUrl(prefs);
    if (want.search !== new URL(location.href).search) { location.replace(want.toString()); return; }
    qty = Math.max(1, +st[QTY_KEY] || 1);
    weights = st.sealedWeights;
    target = st.sealedTargets[`${category}/${slug}`] || 0;
    browser.storage.onChanged.addListener((c, area) => {
      if (area !== "local" || !c.sealedTargets) return;
      target = (c.sealedTargets.newValue || {})[`${category}/${slug}`] || 0;
      paintTargets();
    });
    unitGrams = weights[`${category}/${slug}`] || defaultGrams;
    sortMode = st.boosterSort === "cardmarket" ? "cardmarket" : "perpack";
    buildBar();
    processAll();
    loadMoreIfShort();
  });
  new MutationObserver(muts => {
    if (muts.every(m => m.target.closest?.("#cmf-qtybar") || m.target.classList?.contains("ms-1") ||
                        m.target.classList?.contains("cmf-each") || m.target.querySelector?.(":scope > .cmf-each"))) return;
    clearTimeout(t);
    t = setTimeout(() => { buildBar(); processAll(); if (!loadingAll) { paintNote(); if (sortMode !== "perpack") loadMoreIfShort(); } }, 150);
  }).observe(document.body, { childList: true, subtree: true });
})();
