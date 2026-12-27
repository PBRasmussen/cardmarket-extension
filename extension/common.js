// Cardmarket Listing Filter — helpers shared by the other content scripts
// Loaded first. Only function declarations and constants: nothing here touches the page.

function cmfEl(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// ---------- pages ----------
// A single product's page: /Products/Singles/<set>/<card> or /Products/<category>/<product>
function cmfIsProductPage(path = location.pathname) {
  return /\/Products\/Singles\/[^/]+\/[^/?#]+/i.test(path) ||
         /\/Products\/(?!Singles\b|Search\b)[^/]+\/[^/?#]+/i.test(path);
}
// A list of products: /Products/<category>, /Products/Singles/<set>, /Products/Search
function cmfIsProductList(path = location.pathname) {
  return !cmfIsProductPage(path) && /\/Products(\/[^/?#]+){0,2}\/?$/i.test(path) && !/\/Users\//i.test(path);
}
// Your orders and basket: their rows look like offers, but there's nothing to filter or show as a grid
const cmfIsOrderPage = (path = location.pathname) => /\/(Orders|ShoppingCart)\b/i.test(path);
// Find the block of results on a page (offer rows, or product rows / gallery cards)
function cmfFindResults(doc = document) {
  const offers = [...doc.querySelectorAll(".article-row, [id^='articleRow']")];
  if (offers.length) return { container: offers[0].parentElement, rows: offers, kind: "offers" };
  const prod = [...doc.querySelectorAll("[id^='productRow']")];
  if (prod.length) return { container: prod[0].parentElement, rows: prod, kind: "products" };
  let best = null;
  for (const el of doc.querySelectorAll("main div, main ul, main section, main tbody, body > div div")) {
    const kids = [...el.children];
    if (kids.length < 4 || el.closest("header, nav, footer, form, #cmf-grid, #cmf-presets")) continue;
    const withLink = kids.filter(k => k.querySelector("a[href*='/Products/']"));
    if (withLink.length < 4 || withLink.length < kids.length * 0.7) continue;
    if (!best || withLink.length > best.rows.length) best = { container: el, rows: withLink, kind: "products" };
  }
  return best;
}
function cmfRowKey(r) { return r.id || r.querySelector("a[href*='/Products/']")?.getAttribute("href") || r.textContent.trim().slice(0, 200); }

// Offers you can't buy (seller doesn't ship to you, or a blocklist): their cart button
// is greyed out with a "You cannot buy the offered item…" tooltip
function cmfCantBuy(row) {
  for (const e of row.querySelectorAll("[aria-label],[data-bs-original-title],[data-bs-title],[title]")) {
    const t = (e.getAttribute("aria-label") || "") + " " + (e.getAttribute("data-bs-original-title") || "") + " " +
              (e.getAttribute("data-bs-title") || "") + " " + (e.getAttribute("title") || "");
    if (/cannot buy|does not ship to your country/i.test(t)) return true;
  }
  return false;
}

// ---------- prices and VAT ----------
// Some sellers' prices carry a small raised 1 ("£0.22¹"): VAT is added on top.
// Its digit can run into the price text ("£0.221"), so read prices through this:
// the text without the marker, cut after the two decimals.
function cmfPriceText(el) {
  if (!el) return "";
  const copy = el.cloneNode(true);
  copy.querySelectorAll("sup, .cmf-vat").forEach(s => s.replaceWith(" "));   // .cmf-vat: our own line, see showVat()
  return copy.textContent.replace(/([£€$]\s?\d[\d.,]*?[.,]\d{2})1(?!\d)/g, "$1 ");
}

function cmfHasVatMark(row) {
  if (row.querySelector("sup.vatWarning")) return true;
  if ([...row.querySelectorAll("sup")].some(s => /^\s*\(?[1¹]\)?\s*$/.test(s.textContent))) return true;
  return [...row.querySelectorAll(".price-container, .color-primary")]
    .some(e => /\d\s*¹|[£€$]\s?\d[\d.,]*?[.,]\d{2}\s*1(?!\d)/.test(e.textContent));
}

const VAT_DEFAULT = 20;   // UK rate, used when the marker doesn't give a percentage
const vatPercentIn = t => {
  const m = t.match(/(\d+(?:[.,]\d+)?)\s*%/);
  const pct = m ? parseFloat(m[1].replace(",", ".")) : NaN;
  return pct > 0 && pct < 50 ? pct : VAT_DEFAULT;
};
// The marker's tooltip: "You have to pay an additional 20% VAT. The final amount will
// be shown in your shopping cart." (the attribute depends on whether Bootstrap has run)
function vatMarkPercent(row) {
  for (const e of row.querySelectorAll("sup"))
    for (const a of ["data-bs-original-title", "data-bs-title", "title", "aria-label"]) {
      const t = e.getAttribute(a) || "";
      if (/\bVAT\b/i.test(t)) return vatPercentIn(t);
    }
  return VAT_DEFAULT;
}

// What to multiply an offer's listed price by to include VAT (e.g. 1.2), or 1 if
// none is added: the raised 1, or a notice spelled out in the row or its tooltips
function cmfVatFactor(row) {
  if (row.dataset.cmfVatShown) return +row.dataset.cmfVatShown;   // our own line now says VAT too
  if (cmfHasVatMark(row)) return 1 + vatMarkPercent(row) / 100;
  const bits = [row.textContent || "", ...cmfLabels(row)];
  for (const t of bits) {
    if (!/\bVAT\b/i.test(t) || /incl(uded|uding|\.)?\s*(\d+\s*%\s*)?VAT/i.test(t)) continue;
    if (!/additional|on top|in addition|extra|plus|have to pay|will pay|you'?ll pay/i.test(t)) continue;
    return 1 + vatPercentIn(t) / 100;
  }
  return 1;
}

// ---------- want-list filter (&idWantslist=ID) helpers ----------
// Total results a page reports ("123 Hits"), or null
function cmfHits(doc) {
  const m = (doc.body?.textContent || "").match(/(\d[\d,.]*)\s+Hits/i);
  return m ? parseInt(m[1].replace(/[,.]/g, ""), 10) : null;
}
// Cardmarket ignores the filter for an empty want list and returns everything:
// a "filtered" result about as big as the unfiltered one means that happened
function cmfListIgnored(allHits, listHits) {
  return allHits > 20 && listHits != null && listHits >= allHits * 0.9;
}
// Cardmarket's bot check / block page instead of the real one
function cmfBlocked(res, doc) {
  return res.status === 403 || res.status === 429 || /just a moment|attention required/i.test(doc.title);
}

// ---------- reading offer rows ----------
// All tooltip-style labels inside an element (flags, language icons, condition badges…)
function cmfLabels(el) {
  const out = [];
  el.querySelectorAll("[aria-label],[title],[data-bs-original-title],[data-bs-title],[data-original-title]").forEach(n => {
    for (const a of ["aria-label", "title", "data-bs-original-title", "data-bs-title", "data-original-title"]) {
      const v = n.getAttribute(a);
      if (v) out.push(v.trim());
    }
  });
  return out;
}

function cmfNumber(text) {
  let s = (text || "").replace(/[^\d.,]/g, "");
  if (!s) return NaN;
  const lastComma = s.lastIndexOf(","), lastDot = s.lastIndexOf(".");
  const dec = Math.max(lastComma, lastDot);
  if (dec > -1 && s.length - dec - 1 <= 2) {
    s = s.slice(0, dec).replace(/[.,]/g, "") + "." + s.slice(dec + 1);
  } else {
    s = s.replace(/[.,]/g, "");
  }
  return parseFloat(s);
}
// The first amount of money in a text ("£4.89£1.97" → 4.89), or NaN
function cmfMoney(text) {
  const m = (text || "").match(/[£€$]\s?\d[\d.,]*|\d[\d.,]*\s?[£€$]/);
  return m ? cmfNumber(m[0]) : NaN;
}

// An offer's price as listed (without any VAT added on top), or NaN. Other highlighted
// bits can come before the price: take the first one holding money.
function cmfListedPrice(row) {
  return [...row.querySelectorAll(".price-container, .color-primary")].map(e => cmfMoney(cmfPriceText(e))).find(v => !isNaN(v)) ?? NaN;
}
const cmfAddVat = (listed, factor) => Math.round(listed * factor * 100) / 100;

function cmfRowSeller(row) {
  return [...row.querySelectorAll(".seller-name a, a[href*='/Users/']")].map(a => a.textContent.trim()).find(Boolean) || "";
}
// The seller's country. A list filtered to one country leaves the label out: pass that
// filter's country ID (?sellerCountry=13) to use it instead.
function cmfRowCountry(row, filterId) {
  const m = cmfLabels(row).map(l => l.match(/location:\s*([^<]+)/i)).find(Boolean);
  return m ? m[1].trim() : filterId ? cmfCountryName(filterId) : "";
}
// Copies on offer, or 0 if the row doesn't say
function cmfRowStock(row) {
  return parseInt(row.querySelector(".item-count")?.textContent || "0", 10) || 0;
}
