// Cardmarket Listing Filter — sellers worth combining an order with (booster pages)
// "Also among the cheapest for 3 other boosters": sellers in the 5 cheapest, with enough
// stock for the quantity you're buying, for boosters other than this page's. Same rule as
// "Sellers in the top 5 for several boosters" in mtg-tools (boosters/js/sellers.js), using
// that app's published price data: no extra Cardmarket requests, but prices are as old as it.

(() => {
  const slug = (location.pathname.match(/^(\/[^/]+\/[^/]+\/Products\/Boosters\/)([^/?#]+)/i) || [])[2];
  if (!slug) return;
  const base = location.pathname.slice(0, location.pathname.indexOf(slug));
  const DATA = "https://pbrasmussen.github.io/mtg-tools/data/";
  const TOP_N = 5;

  let data = null, qty = 1, bySeller = new Map();

  async function load() {
    const [meta, sellers, boosters] = await Promise.all(["meta", "sellers", "boosters"].map(async f => {
      const res = await fetch(`${DATA}${f}.json`, { credentials: "omit", referrerPolicy: "no-referrer" });
      if (!res.ok) throw new Error(`${f}: HTTP ${res.status}`);
      return res.json();
    }));
    return { updated: String(meta.updated || "").slice(0, 10), sellers, boosters };
  }

  const countryName = id => Object.keys(CMF_SHIP.countries).find(n => CMF_SHIP.countries[n] === id) || "";

  // seller name → the other boosters they're among the TOP_N cheapest for
  // boosters.json: [name, slug, ukHasMore, euHasMore, [[sellerId, price incl. VAT, qty, countryId, vatAdded], …cheapest first]]
  function index() {
    bySeller = new Map();
    for (const [name, s, , , listings] of data.boosters) {
      if (s.toLowerCase() === slug.toLowerCase()) continue;
      listings
        .filter(([, price, stock, country, vat]) => stock >= qty && cmfPostage(countryName(country), price, qty, vat ? 1.2 : 1) != null)
        .slice(0, TOP_N)
        .forEach(([id, price, stock, , vat], i) => {
          const seller = data.sellers[id];
          if (!seller) return;
          if (!bySeller.has(seller)) bySeller.set(seller, []);
          bySeller.get(seller).push({ name, slug: s, price, stock, vat, rank: i + 1 });
        });
    }
    for (const items of bySeller.values()) items.sort((a, b) => a.price - b.price);
  }

  const make = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  function fillList(list, items) {
    for (const x of items) {
      const li = make("li");
      const a = make("a", null, x.name);
      a.href = `${base}${x.slug}?language=1`;
      li.append(make("b", null, `£${x.price.toFixed(2)}`), x.vat ? " (incl. VAT) · " : " · ", a, ` · ${x.stock} in stock · #${x.rank} cheapest`);
      list.appendChild(li);
    }
    list.appendChild(make("li", "cmf-bs-note", `Booster finder prices from ${data.updated}, before P&P. Check them before you buy.`));
  }

  function addTo(row) {
    if (row.dataset.cmfBs === String(qty)) return;
    row.dataset.cmfBs = String(qty);
    row.querySelector(".cmf-bs")?.remove();
    const link = [...row.querySelectorAll(".seller-name a, a[href*='/Users/']")].find(a => a.textContent.trim());
    const items = link && bySeller.get(link.textContent.trim());
    if (!items) return;
    const box = make("div", "cmf-bs");
    const btn = make("button", null, `Also among the cheapest for ${items.length} other booster${items.length === 1 ? "" : "s"} ▾`);
    btn.type = "button";
    btn.title = "One order means one lot of postage";
    btn.onclick = e => {
      e.preventDefault(); e.stopPropagation();
      const open = box.querySelector("ul");
      if (open) open.remove();
      else { const list = make("ul"); fillList(list, items); box.appendChild(list); }
    };
    box.appendChild(btn);
    (row.querySelector(".col-seller") || link.parentElement).appendChild(box);
  }
  const addAll = () => document.querySelectorAll(".article-row").forEach(addTo);

  browser.storage.local.get({ boosterQty: 1 }).then(async s => {
    qty = Math.max(1, +s.boosterQty || 1);
    try { data = await load(); index(); }
    catch (e) { console.warn("[cmf] booster finder data not loaded:", e.message); return; }   // just leave it out
    addAll();
    let t = null;
    new MutationObserver(muts => {
      if (muts.every(m => m.target.closest?.(".cmf-bs, #cmf-qtybar"))) return;
      clearTimeout(t); t = setTimeout(addAll, 200);
    }).observe(document.body, { childList: true, subtree: true });
    browser.storage.onChanged.addListener((c, area) => {
      if (area !== "local" || !("boosterQty" in c)) return;
      qty = Math.max(1, +c.boosterQty.newValue || 1);
      index(); addAll();
    });
  });
})();
