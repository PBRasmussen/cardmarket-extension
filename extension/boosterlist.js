// Cardmarket Listing Filter — "Real price" on lists of sealed products
// The list's "From" price is the cheapest offer in any language, country or
// condition, before postage (e.g. an opened French pack at 84p with £15.93 P&P).
// Tapping "Real price" fetches that product's page (in English) and
// shows the cheapest price for one, from any country, including P&P.
// Nothing is fetched until you tap.

(() => {
  if (!cmfIsProductList() || !/\/Products\/(?!Singles\b|Search\b)[^/?#]+\/?$/i.test(location.pathname)) return;

  // Cheapest for one, from any country, whatever the product-page settings are
  async function realPrice(href, id) {
    const u = new URL(href, location.href);
    const [category, slug] = id.split("/");
    const { sealedWeights } = await browser.storage.local.get({ sealedWeights: {} });
    const grams = cmfOrderGrams(category, sealedWeights[id] || cmfUnitGrams(category, slug), 1);
    if (cmfHasLanguage(category)) u.searchParams.set("language", "1");
    const key = `cmf-real7:${u.pathname}${u.search}:${grams}`;
    try { const c = JSON.parse(sessionStorage.getItem(key) || "null"); if (c) return c; } catch {}

    const res = await fetch(u.toString(), { credentials: "include" });
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    if (!res.ok || cmfBlocked(res, doc)) return { error: "check" };

    const rows = [...doc.querySelectorAll(".article-row")];
    let best = null, offers = 0;
    for (const row of rows) {
      if (cmfCantBuy(row)) continue;   // seller won't sell/ship to you
      const vat = cmfVatFactor(row);
      const price = cmfAddVat(cmfListedPrice(row), vat);
      if (isNaN(price)) continue;
      offers++;
      const country = cmfRowCountry(row, u.searchParams.get("sellerCountry"));
      const post = cmfPostage(country, price, 1, vat, grams);
      if (post != null && (!best || price + post < best.each)) best = { each: price + post, price, post, country, vat };
    }
    const out = best ? { ...best, offers, grams, partial: rows.length >= 50 } : { error: offers ? "norate" : "none" };
    try { sessionStorage.setItem(key, JSON.stringify(out)); } catch {}
    return out;
  }

  // Saved prices and targets (sealedprices.js), shown without fetching anything
  let saved = {};
  const loadSaved = async () => {
    const all = await browser.storage.local.get(null);
    saved = Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith("hist:") || k === "sealedTargets"));
  };
  function paintSaved(el, id) {
    const s = cmfPriceStory(saved[cmfHistKey(id)]), target = saved.sealedTargets?.[id];
    const hit = !!(s && target && s.price <= target);
    el.classList.toggle("cmf-hit", hit);
    el.textContent = !s ? "" : [
      `${/^Boosters\//i.test(id) ? "" : "≈"}£${s.price.toFixed(2)}${s.day === cmfToday() ? "" : ` on ${cmfDay(s.day)}`}`, s.change,
      target ? `${hit ? "at or below your" : ""} target £${target.toFixed(2)}`.trim() : ""
    ].filter(Boolean).join(" · ");
    el.title = s ? "Cheapest for one incl. VAT and P&P when last checked" : "";
  }

  function addButtons() {
    const res = cmfFindResults();
    if (!res || res.kind === "offers") return;
    for (const row of res.rows) {
      if (row.querySelector(".cmf-real")) continue;
      const link = [...row.querySelectorAll("a[href*='/Products/']")].concat(row.matches("a[href]") ? row : []).find(a => cmfSealedProduct(a.pathname));
      if (!link) continue;
      // Under the booster's name (the price column is too narrow)
      const box = document.createElement("div");
      box.className = "cmf-real";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "Real price";
      btn.title = "Cheapest single English offer including VAT and P&P, any country";
      const out = document.createElement("span");
      out.className = "cmf-real-out";
      const past = document.createElement("span");
      past.className = "cmf-real-past";
      const p = cmfSealedProduct(link.pathname), id = `${p.category}/${p.slug}`;
      paintSaved(past, id);
      box.append(btn, out, past);
      // Gallery cards are one big link: put it inside the card, under the "From" price.
      // List rows: under the booster's name.
      const card = row.querySelector(".galleryBox, a.card, .card");
      const spot = card ? (card.querySelector(".card-body") || card) : (link.parentElement || row);
      if (card) box.classList.add("cmf-real-card");
      spot.appendChild(box);

      btn.onclick = async e => {
        e.preventDefault(); e.stopPropagation();
        btn.disabled = true; out.textContent = "checking…";
        try {
          const r = await realPrice(link.href, id);
          if (r.error === "check") out.textContent = "Cardmarket wants a human check — open any page once, then try again";
          else if (r.error === "none") out.textContent = "No English offers available";
          else if (r.error === "norate") out.textContent = "No postage rate for these sellers";
          else {
            const pack = cmfIsBooster(p.category);
            out.textContent = `${pack ? "" : "≈"}£${r.each.toFixed(2)}${pack ? "/pack" : ""} incl. P&P · ${r.country}`;
            out.title = `£${r.price.toFixed(2)}${r.vat > 1 ? ` (incl. ${Math.round((r.vat - 1) * 100)}% VAT)` : ""} + £${r.post.toFixed(2)} P&P${r.vat > 1 ? " incl. VAT" : ""}${pack ? "" : `, estimated weight ${r.grams} g`} · checked the first ${r.offers} English offers`;
            btn.remove();
            saved[cmfHistKey(id)] = await cmfRecordPrice(id, r.each, r.grams, r.partial);
            paintSaved(past, id);
          }
        } catch {
          out.textContent = "Couldn't check — tap to retry";
        } finally { btn.disabled = false; }
      };
    }
  }

  loadSaved().then(() => {
  addButtons();
  let t = null;
  new MutationObserver(muts => {
    if (muts.every(m => m.target.closest?.(".cmf-real, #cmf-mini, #cmf-scroll"))) return;
    clearTimeout(t);
    t = setTimeout(addButtons, 200);   // also covers endless-scroll pages
  }).observe(document.body, { childList: true, subtree: true });
  });
})();
