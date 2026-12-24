// Cardmarket Listing Filter — booster quantity & P&P per booster
// On a booster's product page: pick how many you're buying. Cardmarket's own
// "amount" filter then shows only sellers with at least that many, and each
// offer's P&P is worked out for that quantity using the postage tables bundled
// from mtg-tools (shipdata.js), the same rule as the booster prices app.

// Shared with boosterlist.js (content scripts share one scope).
// Some EU sellers' offers say you'll pay an additional VAT (usually 20%) on top of
// the listed price; returns the multiplier (e.g. 1.2), or 1 if there's no such notice.
function cmfVatFactor(row) {
  const bits = [row.textContent || ""];
  for (const e of row.querySelectorAll("[aria-label],[data-bs-original-title],[data-bs-title],[title]"))
    for (const a of ["aria-label", "data-bs-original-title", "data-bs-title", "title"]) bits.push(e.getAttribute(a) || "");
  for (const t of bits) {
    if (!/VAT/i.test(t) || /incl(uded|uding|\.)?\s*(\d+\s*%\s*)?VAT/i.test(t)) continue;
    if (!/additional|on top|in addition|extra|plus|have to pay|will pay|you'?ll pay/i.test(t)) continue;
    const m = t.match(/(\d+(?:[.,]\d+)?)\s*%/);
    const pct = m ? parseFloat(m[1].replace(",", ".")) : 20;
    if (pct > 0 && pct < 50) return 1 + pct / 100;
  }
  return 1;
}

(() => {
  if (!/\/Products\/Boosters\/[^/?#]+/i.test(location.pathname)) return;

  // Seller filters use Cardmarket's own URL filters (language=1 → English,
  // sellerCountry=13 → United Kingdom), so they apply to every offer, not just loaded ones.
  // Always English; sellers from any country unless "UK only" is on (remembered).
  const LANG_EN = "1", UK_ID = "13";
  function wantedUrl(prefs) {
    const u = new URL(location.href);
    u.searchParams.set("language", LANG_EN);
    if (prefs.boosterUK) u.searchParams.set("sellerCountry", UK_ID); else u.searchParams.delete("sellerCountry");
    return u;
  }

  const QTYS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 20, 24, 30, 36];
  let qty = 1;   // remembered between visits (storage: boosterQty)

  const money = t => {
    const m = (t || "").match(/[£€$]\s?\d[\d.,]*|\d[\d.,]*\s?[£€$]/);
    if (!m) return NaN;
    let v = m[0].replace(/[^\d.,]/g, "");
    const d = Math.max(v.lastIndexOf(","), v.lastIndexOf("."));
    if (d > -1 && v.length - d - 1 <= 2) v = v.slice(0, d).replace(/[.,]/g, "") + "." + v.slice(d + 1);
    else v = v.replace(/[.,]/g, "");
    return parseFloat(v);
  };

  // Postage in GBP for n packs at `price` (GBP) each from a seller in that country,
  // or null if there's no rate — mtg-tools boosters/js/pricing.js → postage()
  function postage(countryName, price, n) {
    const id = CMF_SHIP.countries[countryName];
    const table = id && CMF_SHIP.shipping[id];
    if (!table) return null;
    const valueEur = (price * n) / CMF_SHIP.eurToGbp.eu;
    const band = CMF_SHIP.valueBandsEur.findIndex(x => x >= valueEur);
    if (band < 0) return null;
    const eur = table[CMF_SHIP.weightBand(n)]?.[band];
    if (eur == null) return null;
    const rate = id == CMF_SHIP.UK ? CMF_SHIP.eurToGbp.uk : CMF_SHIP.eurToGbp.eu;
    return Math.round(eur * rate * 100) / 100;
  }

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

  // The postage tables stop at 500 g (10 packs); above that the real rate is likely higher
  const MAX_RATED = 10;
  const approx = () => qty > MAX_RATED;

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
    const post = postage(rowCountry(row), p.unit, qty);
    return post == null ? null : p.unit + post / qty;
  }

  function processRow(row) {
    if (!row.dataset.cmfIdx) row.dataset.cmfIdx = ++rowCounter;   // Cardmarket's own order
    // Rows hold desktop and mobile copies of the price / P&P: update both
    const ppSpans = [...row.querySelectorAll(".fonticon-shipping-methods")]
      .map(i => i.parentElement?.querySelector(".ms-1") || i.nextElementSibling).filter(Boolean);
    if (!ppSpans.length) return;
    // Some rows have other highlighted bits before the price: take the first one holding money,
    // and try again next time rather than remembering a failure
    if (!row.dataset.cmfPrice || row.dataset.cmfPrice === "NaN") {
      const p = [...row.querySelectorAll(".price-container, .color-primary")].map(e => money(e.textContent)).find(v => !isNaN(v));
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
    const sym = (ppSpans[0].textContent.match(/[£€$]/) || ["£"])[0];
    const fmt = v => `${sym}${v.toFixed(2)}`;
    const post = postage(rowCountry(row), price, qty);
    const ap = approx() ? "≈" : "";
    const notes = [vat > 1 ? `incl. ${Math.round((vat - 1) * 100)}% VAT` : "",
                   p.extra ? `${p.extra} of them from their other listing(s)` : ""].filter(Boolean).join(", ");
    for (const s of ppSpans) {
      if (post == null) { setText(s, `${isNaN(pp1) ? "" : fmt(pp1) + " · "}no postage rate for ${qty}`); continue; }
      setText(s, qty === 1 ? `${fmt(post)} P&P` : `${ap}${fmt(post / qty)} P&P each (${ap}${fmt(post)} for ${qty})`);
      let each = s.parentElement.querySelector(".cmf-each");
      if (!each) { each = document.createElement("span"); each.className = "cmf-each"; s.parentElement.appendChild(each); }
      setText(each, `${ap}${fmt(price + post / qty)} per booster incl. P&P${notes ? ` (${notes})` : ""}`);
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

  const processAll = () => { document.querySelectorAll(".article-row").forEach(processRow); sortRows(); };

  function paintNote(extra) {
    const note = document.querySelector("#cmf-qtybar .cmf-qty-note");
    if (!note) return;
    const n = document.querySelectorAll(".article-row:not(.cmf-qty-short)").length;
    const order = sortMode === "perpack" ? "cheapest per pack incl. P&P" : "Cardmarket's order";
    note.textContent = extra || `${n} offer${n === 1 ? "" : "s"}${qty > 1 ? ` with ${qty}+ available (a seller's listings combined)` : ""} · sorted by ${order} · real P&P for ${qty} to the UK (postage data ${CMF_SHIP.updated})` +
      (approx() ? ` · ≈ postage data only goes up to ${MAX_RATED} packs, so above that it's an estimate and probably low` : "");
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
    for (let i = 0; i < 40; i++) {
      const btn = loadMoreBtn();
      if (!btn) break;
      const before = document.querySelectorAll(".article-row").length;
      paintNote(`Loading every offer so the cheapest per pack comes first… (${before} so far)`);
      btn.click();
      for (let w = 0; w < 40 && document.querySelectorAll(".article-row").length === before; w++) await new Promise(r => setTimeout(r, 150));
      if (document.querySelectorAll(".article-row").length === before) break;   // nothing new came in
      await new Promise(r => setTimeout(r, 400));
    }
    loadingAll = false;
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
      <label>Buying <select class="cmf-qty"></select> booster(s)</label>
      <label>Sort <select class="cmf-sort"><option value="perpack">Cheapest per pack</option><option value="cardmarket">Cardmarket's order</option></select></label>
      <span class="cmf-qty-note"></span>`;
    const sel = bar.querySelector(".cmf-qty");
    const opts = QTYS.includes(qty) ? QTYS : [...QTYS, qty].sort((a, b) => a - b);
    opts.forEach(n => { const o = document.createElement("option"); o.value = n; o.textContent = n; sel.appendChild(o); });
    sel.value = qty;
    sel.onchange = () => {
      qty = +sel.value;
      browser.storage.local.set({ boosterQty: qty });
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
  browser.storage.local.get({ boosterQty: 1, boosterSort: "perpack", boosterUK: false }).then(st => {
    prefs = { boosterUK: st.boosterUK };
    // Apply the remembered seller filters (one reload if the address doesn't match yet)
    const want = wantedUrl(prefs);
    if (want.search !== new URL(location.href).search) { location.replace(want.toString()); return; }
    qty = Math.max(1, +st.boosterQty || 1);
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
