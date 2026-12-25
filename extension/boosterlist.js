// Cardmarket Listing Filter — "Real price" on lists of sealed products
// The list's "From" price is the cheapest offer in any language, country or
// condition, before postage (e.g. an opened French pack at 84p with £15.93 P&P).
// Tapping "Real price" fetches that product's page (English, UK-only if chosen) and
// shows the cheapest price for one, from any country, including P&P.
// Nothing is fetched until you tap.

(() => {
  function cmfCantBuyLocal(row) {
    for (const e of row.querySelectorAll("[aria-label],[data-bs-original-title],[data-bs-title],[title]")) {
      const t = (e.getAttribute("aria-label") || "") + " " + (e.getAttribute("data-bs-original-title") || "") + " " +
                (e.getAttribute("data-bs-title") || "") + " " + (e.getAttribute("title") || "");
      if (/cannot buy|does not ship to your country/i.test(t)) return true;
    }
    return false;
  }
  const cmfCantBuy = cmfCantBuyLocal;

  if (typeof cmfIsProductList !== "function" || !cmfIsProductList() || !/\/Products\/(?!Singles\b|Search\b)[^/?#]+\/?$/i.test(location.pathname)) return;

  const money = t => {
    const m = (t || "").match(/[£€$]\s?\d[\d.,]*|\d[\d.,]*\s?[£€$]/);
    if (!m) return NaN;
    let v = m[0].replace(/[^\d.,]/g, "");
    const d = Math.max(v.lastIndexOf(","), v.lastIndexOf("."));
    if (d > -1 && v.length - d - 1 <= 2) v = v.slice(0, d).replace(/[.,]/g, "") + "." + v.slice(d + 1);
    else v = v.replace(/[.,]/g, "");
    return parseFloat(v);
  };

  function offerCountry(row, fallbackId) {
    for (const e of row.querySelectorAll("[aria-label],[data-bs-original-title],[title]")) {
      const t = e.getAttribute("aria-label") || e.getAttribute("data-bs-original-title") || e.getAttribute("title") || "";
      const m = t.match(/location:\s*([^<]+)/i);
      if (m) return m[1].trim();
    }
    return fallbackId ? Object.keys(CMF_SHIP.countries).find(n => String(CMF_SHIP.countries[n]) === fallbackId) || "" : "";
  }

  async function realPrice(href, qty, ukOnly) {
    const u = new URL(href, location.href);
    const { category, slug } = cmfSealedProduct(u.pathname);
    const { sealedWeights } = await browser.storage.local.get({ sealedWeights: {} });
    const grams = cmfOrderGrams(category, sealedWeights[`${category}/${slug}`] || cmfUnitGrams(category, slug), qty);
    if (cmfHasLanguage(category)) u.searchParams.set("language", "1");
    if (ukOnly) u.searchParams.set("sellerCountry", "13");
    const key = `cmf-real6:${u.pathname}${u.search}:${qty}:${grams}`;
    try { const c = JSON.parse(sessionStorage.getItem(key) || "null"); if (c) return c; } catch {}

    const res = await fetch(u.toString(), { credentials: "include" });
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    if (!res.ok || /just a moment/i.test(doc.title)) return { error: "check" };

    const sc = u.searchParams.get("sellerCountry");
    let best = null, offers = 0;
    for (const row of doc.querySelectorAll(".article-row")) {
      if (cmfCantBuy(row)) continue;   // seller won't sell/ship to you
      const listed = [...row.querySelectorAll(".price-container, .color-primary")].map(e => money(cmfPriceText(e))).find(v => !isNaN(v));
      const vat = cmfVatFactor(row);   // VAT some EU sellers add on top
      const price = listed == null ? NaN : Math.round(listed * vat * 100) / 100;
      const avail = parseInt(row.querySelector(".item-count")?.textContent || "0", 10);
      if (isNaN(price) || (avail && avail < qty)) continue;
      offers++;
      const country = offerCountry(row, sc);
      const post = cmfPostage(country, price, qty, vat, grams);
      if (post == null) continue;
      const each = price + post / qty;
      if (!best || each < best.each) best = { each, price, post, country, vat, grams: cmfIsBooster(category) ? 0 : grams };
    }
    const out = best ? { ...best, offers, partial: doc.querySelectorAll(".article-row").length >= 50, grams1: grams } : { error: offers ? "norate" : "none" };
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
        // Always a single pack from any country, whatever the booster-page settings are
        const qty = 1, boosterUK = false;
        try {
          const r = await realPrice(link.href, qty, boosterUK);
          const where = boosterUK ? "UK" : "English";
          if (r.error === "check") out.textContent = "Cardmarket wants a human check — open any page once, then try again";
          else if (r.error === "none") out.textContent = `No ${where} offers with ${qty}+ available`;
          else if (r.error === "norate") out.textContent = "No postage rate for these sellers";
          else {
            out.textContent = `${r.grams ? "≈" : ""}£${r.each.toFixed(2)}${r.grams ? "" : "/pack"} incl. P&P${qty > 1 ? ` (buying ${qty})` : ""} · ${r.country}`;
            out.title = `£${r.price.toFixed(2)}${r.vat > 1 ? ` (incl. ${Math.round((r.vat - 1) * 100)}% VAT)` : ""} + £${r.post.toFixed(2)} P&P${qty > 1 ? ` for ${qty}` : ""}${r.vat > 1 ? " incl. VAT" : ""}${r.grams ? `, estimated weight ${r.grams} g` : ""} · checked the first ${r.offers} ${where} offers`;
            btn.remove();
            saved[cmfHistKey(id)] = await cmfRecordPrice(id, r.each, r.grams1, r.partial);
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
