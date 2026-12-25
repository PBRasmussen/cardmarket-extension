// Cardmarket Listing Filter — content script
// Cardmarket's markup changes now and then, so detection is attribute/text based
// rather than relying on one exact selector.

const DEFAULTS = {
  enabled: false,    // the toolbar filter is opt-in
  language: "English",
  country: "United Kingdom",
  maxPrice: "",      // blank = no limit
  minQty: "",        // blank = no limit
  mode: "hide",      // "hide" | "dim"
  wantsOnly: false,
  grid: false,
  hideUnbuyable: true,   // hide offers whose seller won't sell/ship to you
  showCsv: false,    // CSV button on the "N / N match" badge (options page)
  wants: null        // { names: [...] } filled in by wants.js
};
let wantIndex = cmfWantIndex(null);
const normName = cmfCardName;
function rebuildWants() { wantIndex = cmfWantIndex(settings.wants); }

// ---------- shared helpers (used by presets.js / scroll.js too) ----------
// A single product's page: /Products/Singles/<set>/<card> or /Products/<category>/<product>
function cmfIsProductPage(path = location.pathname) {
  return /\/Products\/Singles\/[^/]+\/[^/?#]+/i.test(path) ||
         /\/Products\/(?!Singles\b|Search\b)[^/]+\/[^/?#]+/i.test(path);
}
// A list of products: /Products/<category>, /Products/Singles/<set>, /Products/Search
function cmfIsProductList(path = location.pathname) {
  return !cmfIsProductPage(path) && /\/Products(\/[^/?#]+){0,2}\/?$/i.test(path) && !/\/Users\//i.test(path);
}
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
  const bits = [row.textContent || "", ...labels(row)];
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

const ROW_SELECTORS = [".article-row", "[id^='articleRow']", ".table-body > .row"];
let settings = { ...DEFAULTS };
let lastMatches = [];

function findRows() {
  for (const sel of ROW_SELECTORS) {
    const rows = document.querySelectorAll(sel);
    if (rows.length) return [...rows];
  }
  return [];
}

// All tooltip-style labels inside an element (flags, language icons, condition badges…)
function labels(el) {
  const out = [];
  el.querySelectorAll("[aria-label],[title],[data-bs-original-title],[data-original-title]").forEach(n => {
    for (const a of ["aria-label", "title", "data-bs-original-title", "data-original-title"]) {
      const v = n.getAttribute(a);
      if (v) out.push(v.trim());
    }
  });
  return out;
}

function parseNumber(text) {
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

function readRow(row) {
  const lbls = labels(row);
  const lower = lbls.map(l => l.toLowerCase());

  const sellerEl = row.querySelector(".seller-name a, .seller-info a, a[href*='/Users/']");
  const seller = sellerEl ? sellerEl.textContent.trim() : "";

  const locLabel = lbls.find(l => /location/i.test(l)) || "";
  const country = locLabel.replace(/.*location:\s*/i, "").trim();

  const priceEl = row.querySelector(".price-container, .col-offer .price, [class*='price']");
  // The offer box can hold the price and the P&P together ("£4.89£1.97"): split them
  const rawPrice = cmfPriceText(priceEl).trim();
  const amounts = rawPrice.match(/[£€$]\s?\d[\d.,]*\d|[£€$]\s?\d|\d[\d.,]*\s?[£€$]/g) || [];
  const priceText = (amounts[0] || rawPrice.split(/\s{2,}|\n/)[0] || "").trim();
  const ppText = (amounts[1] || "").trim();
  const listed = parseNumber(priceText);
  // The price you'd really pay for the card: with any VAT the listed price leaves out
  const vat = cmfVatFactor(row);
  const price = Math.round(listed * vat * 100) / 100;

  const qtyEl = row.querySelector(".item-count, .amount-container, [class*='amount']");
  const qty = qtyEl ? parseInt(qtyEl.textContent.replace(/\D/g, ""), 10) : NaN;

  const nameEl = row.querySelector("a[href*='/Products/Singles/'], a[href*='/Cards/']");
  const name = nameEl ? normName(nameEl.textContent) : "";
  const printing = cmfPrinting(nameEl?.getAttribute("href"));

  return { row, seller, country, lower, price, listed, vat, priceText, ppText, qty, name, printing };
}

// A check only applies when the row actually shows that information
// (e.g. a seller's own offers page has no per-row seller country).
const KNOWN_LANGS = ["english","german","french","italian","spanish","portuguese","japanese","korean","russian","s-chinese","t-chinese","chinese"];

function matches(info) {
  const lang = settings.language.trim().toLowerCase();
  const rowLangs = info.lower.filter(l => KNOWN_LANGS.some(k => l === k || l.endsWith(": " + k)));
  if (lang && rowLangs.length && !rowLangs.some(l => l === lang || l.endsWith(": " + lang))) return false;

  const ctry = settings.country.trim().toLowerCase();
  if (ctry && info.country && !info.country.toLowerCase().includes(ctry)) return false;

  const maxP = parseFloat(settings.maxPrice);
  if (!isNaN(maxP) && !isNaN(info.price) && info.price > maxP) return false;

  const minQ = parseInt(settings.minQty, 10);
  if (!isNaN(minQ) && !isNaN(info.qty) && info.qty < minQ) return false;

  return true;
}

function failsWants(info) {
  // On merged seller pages Cardmarket has already matched these; this check (by printing)
  // below stays on as a second safety net.
  return settings.wantsOnly && wantIndex.size && info.name && !cmfIsWanted(wantIndex, info.name, info.printing);
}

function setPrehide() {
  document.documentElement.classList.toggle("cmf-prehide", !!(settings.enabled || settings.wantsOnly || settings.grid || settings.hideUnbuyable));
}

// ---------- rarity (shown on grid cards) ----------
const RARITY = { "mythic": 1, "mythic rare": 1, "special": 2, "masterpiece": 2, "bonus": 2,
  "rare": 3, "time shifted": 3, "uncommon": 4, "common": 5, "land": 6, "token": 7, "tip card": 8, "code card": 8 };
function rarityName(info) {
  for (const l of info.lower) { const k = l.replace(/^rarity:\s*/, ""); if (k in RARITY) return k; }
  return "";
}
// "£1.20 incl. VAT" under each copy of a price that leaves VAT out. Sealed product
// pages already show their own total including VAT and P&P (booster.js).
const SHOW_VAT = !cmfIsProductPage() || /\/Products\/Singles\//i.test(location.pathname);
const realText = info => `${(info.priceText.match(/[£€$]/) || ["£"])[0]}${info.price.toFixed(2)}`;
function showVat(info) {
  const row = info.row;
  if (!SHOW_VAT || info.vat === 1 || isNaN(info.price) || row.dataset.cmfVatShown) return;
  row.dataset.cmfVatShown = String(info.vat);
  for (const e of row.querySelectorAll(".color-primary")) {
    if (parseNumber(cmfPriceText(e)) !== info.listed) continue;   // some icons have this class too
    const line = el("div", "cmf-vat", `${realText(info)} incl. VAT`);
    const box = e.parentElement;
    if (box === row || box.matches(".price-container, .col-offer")) box.appendChild(line); else box.after(line);
  }
}

// A card's offers come cheapest first by the listed price: put them in order of the
// real one. Left alone if Cardmarket's own order isn't cheapest first.
const SORT_REAL = /\/(Products\/Singles\/[^/]+|Cards)\/[^/]+/i.test(location.pathname) && !/\/Users\//i.test(location.pathname);
let rowOrder = 0;
function sortByReal(infos) {
  if (!SORT_REAL) return;
  for (const { row } of infos) if (!row.dataset.cmfOrder) row.dataset.cmfOrder = ++rowOrder;
  const box = infos[0].row.parentElement;
  if (infos.some(i => isNaN(i.price) || i.row.parentElement !== box)) return;
  const theirs = [...infos].sort((a, b) => a.row.dataset.cmfOrder - b.row.dataset.cmfOrder);
  if (theirs.some((i, n) => n && i.listed < theirs[n - 1].listed)) return;
  const ours = [...theirs].sort((a, b) => a.price - b.price);
  if (ours.every((i, n) => i === infos[n])) return;
  const end = infos[infos.length - 1].row.nextSibling;   // keep what follows the offers in place
  ours.forEach(i => box.insertBefore(i.row, end));
}

function apply() {
  document.documentElement.dataset.cmfReady = "1";
  const rows = findRows();
  lastMatches = [];
  rows.forEach(r => r.classList.remove("cmf-hide", "cmf-dim", "cmf-match", "cmf-cantbuy"));

  if (!rows.length) { removeBadge(); renderGrid([]); return; }
  const infos = rows.map(readRow);
  infos.forEach(showVat);
  sortByReal(infos);
  rows.forEach(r => r.classList.add("cmf-done"));   // checked: allowed to show
  rows.forEach(addRowWantButton);
  hideWantedButtons(infos);
  // Offers you can't buy are hidden whatever else is set
  const cantBuy = new Set(settings.hideUnbuyable ? infos.filter(i => cmfCantBuy(i.row)).map(i => i.row) : []);
  cantBuy.forEach(r => r.classList.add("cmf-hide", "cmf-cantbuy"));
  if (!settings.enabled && !settings.wantsOnly) { removeBadge(); renderGrid(infos); return; }

  for (const info of infos) {
    const row = info.row;
    if (cantBuy.has(row)) continue;
    if (failsWants(info)) {
      row.classList.add("cmf-hide");          // not on a want list: always hidden
    } else if (!settings.enabled || matches(info)) {
      row.classList.add("cmf-match");
      lastMatches.push(info);
    } else {
      row.classList.add(settings.mode === "dim" ? "cmf-dim" : "cmf-hide");
    }
  }
  showBadge(lastMatches.length, rows.length);
  renderGrid(infos);
}

// "♡ Want" next to the shopping-cart button in list view
function addRowWantButton(row) {
  if (row.dataset.cmfWant || typeof cmfWantButton !== "function") return;
  // Only singles can go on a want list
  const link = row.querySelector("a[href*='/Products/Singles/']");
  if (!link) return;
  row.dataset.cmfWant = "1";
  const name = normName(link.textContent);
  // Cardmarket rows often contain separate desktop and mobile copies of the
  // cart button (one hidden), so put a Want button beside every copy.
  const carts = row.querySelectorAll("button[aria-label*='cart' i], button[title*='cart' i], button[class*='cart' i], form[action*='Cart' i] button, [class*='fonticon-cart'], [class*='shopping-cart']");
  const spots = new Set();
  carts.forEach(c => spots.add(c.closest("form") || c.closest("button, a") || c));
  if (spots.size) {
    spots.forEach(spot => spot.after(cmfWantButton(link.href, name, "cmf-row-want")));
  } else {
    const priceBox = row.querySelector(".price-container, [class*='price']");
    (priceBox ? priceBox.parentElement : row).appendChild(cmfWantButton(link.href, name, "cmf-row-want"));
  }
}

// Hide ♡ Want on printings that are already on one of your want lists
function hideWantedButtons(infos) {
  for (const info of infos) {
    const wanted = cmfIsWanted(wantIndex, info.name, info.printing);
    info.row.querySelectorAll(".cmf-want-btn").forEach(b => b.classList.toggle("cmf-want-hidden", wanted));
    const card = gridCards.get(info.row);
    card?.querySelectorAll(".cmf-want-btn").forEach(b => b.classList.toggle("cmf-want-hidden", wanted));
  }
}

// Rows hold a desktop cart button (next to the quantity picker, adds straight away)
// and a mobile one (opens a pop-up). Use the one that sits with the quantity picker.
function pickCart(row) {
  const found = [...row.querySelectorAll("button[aria-label*='cart' i], button[title*='cart' i], button[class*='cart' i], form[action*='Cart' i] button, [class*='fonticon-cart']")]
    .map(c => c.closest("button, a") || c);
  const btns = [...new Set(found)];
  for (const b of btns) {
    let p = b.parentElement;
    for (let i = 0; i < 4 && p && p !== row; i++, p = p.parentElement) {
      const sel = p.querySelector("select");
      if (sel) return { target: b, qtySel: sel };
    }
  }
  return { target: btns[btns.length - 1] || null, qtySel: null };
}

// ---------- picture pop-up for copied-in rows ----------
// Rows added by endless scroll / Wants only are copies, so Cardmarket's camera
// pop-up isn't attached to them: show the card picture ourselves.
function showPicture(src, title) {
  document.getElementById("cmf-imgpop")?.remove();
  const pop = el("div");
  pop.id = "cmf-imgpop";
  const img = el("img"); img.src = src; img.alt = title || "";
  pop.appendChild(img);
  if (title) pop.appendChild(el("div", "cmf-imgpop-title", title));
  pop.onclick = () => pop.remove();
  document.body.appendChild(pop);
}
document.addEventListener("click", e => {
  const cam = e.target.closest?.(".col-thumbnail, .thumbnail-icon, [class*='fonticon-camera']");
  const row = cam?.closest(".article-row");
  if (!row || !row.classList.contains("cmf-imported")) return;
  const src = rowImage(row);
  if (!src) return;
  e.preventDefault(); e.stopPropagation();
  showPicture(src, row.querySelector("a[href*='/Products/']")?.textContent.trim());
}, true);

// ---------- grid view ----------
// Builds picture cards from the (already filtered) rows; the original rows stay
// in the page, hidden, so Cardmarket's own buttons keep working behind the scenes.
const gridCards = new WeakMap();
const CONDITIONS = { "mint": "MT", "near mint": "NM", "excellent": "EX", "good": "GD", "light played": "LP", "played": "PL", "poor": "PO" };

function rowImage(row) {
  const html = row.outerHTML.replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  const urls = html.match(/(?:https?:)?\/\/[^"'\s<>()]+?\.(?:jpe?g|png|webp)/gi) || [];
  const pick = urls.find(u => /product-images|\/items?\/|cardImage|s3\./i.test(u)) ||
               urls.find(u => !/flag|icon|sprite|\/img\//i.test(u));
  return pick ? (pick.startsWith("//") ? "https:" + pick : pick) : "";
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function makeCard(info) {
  const row = info.row;
  const link = row.querySelector("a[href*='/Products/Singles/'], a[href*='/Cards/'], a[href*='/Products/']");
  const href = link ? link.href : location.href;
  const title = link ? link.textContent.trim() : "Offer";

  const card = el("div", "cmf-g-card");
  const imgLink = el("a", "cmf-g-img");
  imgLink.href = href;
  const src = rowImage(row);
  if (src) { const img = el("img"); img.loading = "lazy"; img.src = src; img.alt = title; imgLink.appendChild(img); }
  else imgLink.appendChild(el("span", "cmf-g-noimg", title));
  card.appendChild(imgLink);

  const body = el("div", "cmf-g-body");
  const name = el("a", "cmf-g-name", title); name.href = href;
  body.appendChild(name);

  const tags = [];
  const rar = rarityName(info);
  if (rar) tags.push(rar.replace(/\b\w/g, c => c.toUpperCase()));
  const cond = info.lower.find(l => CONDITIONS[l]);
  if (cond) tags.push(CONDITIONS[cond]);
  const lang = info.lower.find(l => KNOWN_LANGS.includes(l));
  if (lang) tags.push(lang[0].toUpperCase() + lang.slice(1));
  if (info.lower.some(l => l === "foil" || l.endsWith(": foil"))) tags.push("Foil");
  if (info.seller && !/\/Users\//.test(location.pathname)) tags.push(info.seller);
  if (tags.length) body.appendChild(el("div", "cmf-g-meta", tags.join(" · ")));

  const priceRow = el("div", "cmf-g-price");
  const priceBox = el("span", "cmf-g-pricebox");
  const plusVat = info.vat > 1 && !isNaN(info.price);
  priceBox.appendChild(el("span", null, plusVat ? realText(info) : info.priceText));
  if (plusVat) priceBox.appendChild(el("span", "cmf-g-pp", `incl. VAT (listed ${info.priceText})`));
  if (info.ppText) priceBox.appendChild(el("span", "cmf-g-pp", `+ ${info.ppText} P&P`));
  priceRow.appendChild(priceBox);
  if (!isNaN(info.qty)) priceRow.appendChild(el("span", "cmf-g-qty", "×" + info.qty));
  body.appendChild(priceRow);

  const { target, qtySel: rowQtySel } = pickCart(row);
  const btns = el("div", "cmf-g-btns");
  const isSingle = !!(link && /\/Products\/Singles\//.test(link.href));
  // Non-singles: mirror the row's quantity picker next to Add to cart
  if (target && !isSingle) {
    const rowQty = rowQtySel;
    if (rowQty) {
      const q = el("select", "cmf-g-qtysel");
      [...rowQty.options].forEach(o => { const c = el("option", null, o.text.trim()); c.value = o.value; q.appendChild(c); });
      q.value = rowQty.value;
      q.onchange = () => { rowQty.value = q.value; rowQty.dispatchEvent(new Event("input", { bubbles: true })); rowQty.dispatchEvent(new Event("change", { bubbles: true })); };
      btns.appendChild(q);
    }
  }
  if (target) {
    const add = el("button", "cmf-g-cart", "🛒 Add");
    add.type = "button";
    add.onclick = () => { target.click(); add.textContent = "Added ✓"; setTimeout(() => (add.textContent = "🛒 Add"), 1500); };
    btns.appendChild(add);
  }
  if (isSingle && typeof cmfWantButton === "function") btns.appendChild(cmfWantButton(link.href, info.name, "cmf-g-want"));
  if (btns.children.length) body.appendChild(btns);
  card.appendChild(body);
  return card;
}

// A single product's page (e.g. /Products/Singles/<set>/<card>) lists offers for one
// card, so a grid of identical pictures isn't useful: always use the list there.
const PRODUCT_PAGE = cmfIsProductPage();

function renderGrid(infos) {
  let grid = document.getElementById("cmf-grid");
  const container = infos[0]?.row.parentElement;
  if (!settings.grid || !container || PRODUCT_PAGE) {
    grid?.remove();
    document.querySelectorAll(".cmf-grid-src").forEach(c => c.classList.remove("cmf-grid-src"));
    return;
  }
  if (!grid) { grid = el("div"); grid.id = "cmf-grid"; container.before(grid); }
  container.classList.add("cmf-grid-src");
  const frag = document.createDocumentFragment();
  for (const info of infos) {
    if (info.row.classList.contains("cmf-hide")) continue;
    let card = gridCards.get(info.row);
    if (!card) {
      card = makeCard(info); gridCards.set(info.row, card);
      if (cmfIsWanted(wantIndex, info.name, info.printing)) card.querySelectorAll(".cmf-want-btn").forEach(b => b.classList.add("cmf-want-hidden"));
    }
    card.classList.toggle("cmf-dim", info.row.classList.contains("cmf-dim"));
    frag.appendChild(card);
  }
  grid.replaceChildren(frag);
  if (!grid.children.length) grid.appendChild(el("div", "cmf-g-empty", "No offers match your filters on the pages loaded so far."));
}

function showBadge(n, total) {
  let b = document.getElementById("cmf-badge");
  if (!b) {
    b = document.createElement("div");
    b.id = "cmf-badge";
    b.innerHTML = '<span></span><button type="button">CSV</button>';
    b.querySelector("button").addEventListener("click", exportCsv);
    document.body.appendChild(b);
  }
  b.querySelector("span").textContent = `${n} / ${total} match`;
  b.querySelector("button").hidden = !settings.showCsv;
  b.classList.toggle("cmf-warn", n === 0);
}

function removeBadge() {
  document.getElementById("cmf-badge")?.remove();
}

function exportCsv() {
  const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [["Card", "Seller", "Country", "Price incl. VAT", "P&P", "Quantity", "Page"].map(esc).join(",")];
  for (const m of lastMatches) {
    lines.push([m.name, m.seller, m.country, isNaN(m.price) ? m.priceText : m.price, m.ppText ? parseNumber(m.ppText) : "", isNaN(m.qty) ? "" : m.qty, location.href].map(esc).join(","));
  }
  const blob = new Blob([lines.join("\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  const title = (document.querySelector("h1")?.textContent || "cardmarket").trim().replace(/[^\w\- ]+/g, "").slice(0, 60);
  a.download = `${title || "cardmarket"} listings.csv`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// Re-run when "Load more" adds rows
let pending = null;
new MutationObserver(muts => {
  const OURS = "#cmf-badge, #cmf-grid, #cmf-scroll, #cmf-presets, #cmf-wpop, #cmf-rpop, #cmf-mini, #cmf-fab, #cmf-imgpop, .cmf-want-btn, .cmf-sw, .cmf-bs, .cmf-vat";
  const ours = n => n.nodeType !== 1 || (n.matches && (n.matches(OURS) || n.closest(OURS)));
  if (muts.every(m => (m.target.closest && m.target.closest(OURS)) ||
                      [...m.addedNodes, ...m.removedNodes].every(ours) && (m.addedNodes.length || m.removedNodes.length))) return;
  clearTimeout(pending);
  const unchecked = document.querySelector(".article-row:not(.cmf-done), [id^='articleRow']:not(.cmf-done)");
  pending = setTimeout(apply, unchecked ? 30 : 300);
}).observe(document.body, { childList: true, subtree: true });

browser.storage.local.get(DEFAULTS).then(s => { settings = s; rebuildWants(); setPrehide(); apply(); });
browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !Object.keys(changes).some(k => k in DEFAULTS)) return;
  for (const [k, v] of Object.entries(changes)) settings[k] = v.newValue;
  if ("wants" in changes) rebuildWants();
  setPrehide();
  apply();
});
