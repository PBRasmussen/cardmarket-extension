// Cardmarket Listing Filter — "Real price" on booster lists
// The list's "From" price is the cheapest offer in any language, country or
// condition, before postage (e.g. an opened French pack at 84p with £15.93 P&P).
// Tapping "Real price" fetches that booster's page (English, UK-only if chosen) and
// shows the cheapest price for one pack, from any country, including P&P.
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

  if (typeof cmfIsProductList !== "function" || !cmfIsProductList() || !/\/Products\/Booster/i.test(location.pathname)) return;

  const money = t => {
    const m = (t || "").match(/[£€$]\s?\d[\d.,]*|\d[\d.,]*\s?[£€$]/);
    if (!m) return NaN;
    let v = m[0].replace(/[^\d.,]/g, "");
    const d = Math.max(v.lastIndexOf(","), v.lastIndexOf("."));
    if (d > -1 && v.length - d - 1 <= 2) v = v.slice(0, d).replace(/[.,]/g, "") + "." + v.slice(d + 1);
    else v = v.replace(/[.,]/g, "");
    return parseFloat(v);
  };

  // Same rule as booster.js / mtg-tools pricing.js → postage()
  function postage(countryName, price, n) {
    const id = CMF_SHIP.countries[countryName];
    const table = id && CMF_SHIP.shipping[id];
    if (!table) return null;
    const band = CMF_SHIP.valueBandsEur.findIndex(x => x >= (price * n) / CMF_SHIP.eurToGbp.eu);
    if (band < 0) return null;
    const eur = table[CMF_SHIP.weightBand(n)]?.[band];
    if (eur == null) return null;
    return Math.round(eur * (id == CMF_SHIP.UK ? CMF_SHIP.eurToGbp.uk : CMF_SHIP.eurToGbp.eu) * 100) / 100;
  }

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
    u.searchParams.set("language", "1");
    if (ukOnly) u.searchParams.set("sellerCountry", "13");
    const key = `cmf-real2:${u.pathname}${u.search}:${qty}`;
    try { const c = JSON.parse(sessionStorage.getItem(key) || "null"); if (c) return c; } catch {}

    const res = await fetch(u.toString(), { credentials: "include" });
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    if (!res.ok || /just a moment/i.test(doc.title)) return { error: "check" };

    const sc = u.searchParams.get("sellerCountry");
    let best = null, offers = 0;
    for (const row of doc.querySelectorAll(".article-row")) {
      if (cmfCantBuy(row)) continue;   // seller won't sell/ship to you
      const listed = [...row.querySelectorAll(".price-container, .color-primary")].map(e => money(e.textContent)).find(v => !isNaN(v));
      const vat = typeof cmfVatFactor === "function" ? cmfVatFactor(row) : 1;   // VAT some EU sellers add on top
      const price = listed == null ? NaN : Math.round(listed * vat * 100) / 100;
      const avail = parseInt(row.querySelector(".item-count")?.textContent || "0", 10);
      if (isNaN(price) || (avail && avail < qty)) continue;
      offers++;
      const country = offerCountry(row, sc);
      const post = postage(country, price, qty);
      if (post == null) continue;
      const each = price + post / qty;
      if (!best || each < best.each) best = { each, price, post, country, vat };
    }
    const out = best ? { ...best, offers } : { error: offers ? "norate" : "none" };
    try { sessionStorage.setItem(key, JSON.stringify(out)); } catch {}
    return out;
  }

  function addButtons() {
    const res = cmfFindResults();
    if (!res || res.kind === "offers") return;
    for (const row of res.rows) {
      if (row.querySelector(".cmf-real")) continue;
      const link = row.querySelector("a[href*='/Products/Booster']");
      if (!link) continue;
      // Under the booster's name (the price column is too narrow)
      const box = document.createElement("div");
      box.className = "cmf-real";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "Real price";
      btn.title = "Cheapest single English pack including P&P, any country";
      const out = document.createElement("span");
      out.className = "cmf-real-out";
      box.append(btn, out);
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
            out.textContent = `£${r.each.toFixed(2)}/pack incl. P&P${qty > 1 ? ` (buying ${qty})` : ""} · ${r.country}`;
            out.title = `£${r.price.toFixed(2)}${r.vat > 1 ? ` (incl. ${Math.round((r.vat - 1) * 100)}% VAT)` : ""} + £${r.post.toFixed(2)} P&P${qty > 1 ? ` for ${qty}` : ""} · checked the first ${r.offers} ${where} offers`;
            btn.remove();
          }
        } catch {
          out.textContent = "Couldn't check — tap to retry";
        } finally { btn.disabled = false; }
      };
    }
  }

  addButtons();
  let t = null;
  new MutationObserver(muts => {
    if (muts.every(m => m.target.closest?.(".cmf-real, #cmf-mini, #cmf-scroll"))) return;
    clearTimeout(t);
    t = setTimeout(addButtons, 200);   // also covers endless-scroll pages
  }).observe(document.body, { childList: true, subtree: true });
})();
