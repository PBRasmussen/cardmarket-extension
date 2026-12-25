// Cardmarket Listing Filter — price history and targets for sealed products
// Remembers the cheapest price for one, including VAT and P&P, each time a product's
// offers are read: opening its page, tapping "Real price", or the quiet refresh of
// combined-order prices. Kept in this extension only.
//   "hist:<Category>/<slug>" → [[day, price, grams, partial], …oldest first]
//   sealedTargets            → { "<Category>/<slug>": price }
// partial = only the first 50 offers were read, so a cheaper-to-post seller may be missing.
// Prices are only compared with ones worked out the same way (same weight, same partial).

const cmfHistKey = id => `hist:${id}`;
const cmfToday = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const cmfDay = day => new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

// Several prices can be recorded at once: queue them so none is lost
let cmfHistQueue = Promise.resolve();
function cmfRecordPrice(id, each, grams, partial) {
  const run = async () => {
    const key = cmfHistKey(id), day = cmfToday();
    const old = (await browser.storage.local.get({ [key]: [] }))[key];
    const points = old.filter(p => !(p[0] === day && p[3] === (partial ? 1 : 0)));
    points.push([day, Math.round(each * 100) / 100, grams, partial ? 1 : 0]);
    const kept = points.slice(-200);
    await browser.storage.local.set({ [key]: kept });
    return kept;
  };
  return (cmfHistQueue = cmfHistQueue.then(run, run));
}

// What to say about a product's saved prices, or null if there are none
function cmfPriceStory(points) {
  if (!points?.length) return null;
  const now = points[points.length - 1];
  const same = points.filter(p => p !== now && p[0] < now[0] && p[2] === now[2] && p[3] === now[3]);
  const weekAgo = new Date(Date.parse(now[0]) - 6 * 86400000).toISOString().slice(0, 10);
  const then = same.filter(p => p[0] <= weekAgo).pop() || same[0];   // about a week back, or the oldest there is
  const low = same.reduce((a, p) => (p[1] < a[1] ? p : a), now);
  let change = "";
  if (then) {
    const d = Math.round((now[1] - then[1]) * 100) / 100;
    change = d === 0 ? `same as ${cmfDay(then[0])}` : `${d < 0 ? "down" : "up"} £${Math.abs(d).toFixed(2)} since ${cmfDay(then[0])}`;
  }
  return { day: now[0], price: now[1], change, dir: then ? Math.sign(now[1] - then[1]) : 0, low: low === now ? null : { day: low[0], price: low[1] }, tracked: same.length };
}

// ---------- the line in the blue bar on a product's page ----------
(() => {
  const product = cmfSealedProduct();
  if (!product) return;
  const id = `${product.category}/${product.slug}`, key = cmfHistKey(id);
  let points = [], targets = {};

  function paint() {
    const bar = document.getElementById("cmf-qtybar");
    if (!bar) return;
    let line = bar.querySelector(".cmf-hist");
    if (!line) {
      line = document.createElement("div");
      line.className = "cmf-hist";
      const text = document.createElement("span");
      const label = document.createElement("label");
      label.className = "cmf-opt";
      label.title = "Offers at or below this, including VAT and P&P, are highlighted";
      const input = document.createElement("input");
      Object.assign(input, { type: "number", min: "0", step: "0.01", inputMode: "decimal", className: "cmf-hist-tgt" });
      input.onchange = async () => {
        const v = parseFloat(input.value);
        targets = (await browser.storage.local.get({ sealedTargets: {} })).sealedTargets;
        if (v > 0) targets[id] = v; else delete targets[id];
        await browser.storage.local.set({ sealedTargets: targets });
      };
      label.append("Target £", input);
      line.append(label, text);
      bar.appendChild(line);
    }
    const input = line.querySelector("input"), text = line.querySelector("span");
    if (document.activeElement !== input) input.value = targets[id] || "";
    const s = cmfPriceStory(points);
    const hit = s && targets[id] && s.price <= targets[id];
    line.classList.toggle("cmf-hit", !!hit);
    text.textContent = !s ? "" : [
      `Cheapest for one incl. P&P: ${cmfIsBooster(product.category) ? "" : "≈"}£${s.price.toFixed(2)}${s.day === cmfToday() ? "" : ` on ${cmfDay(s.day)}`}`,
      s.change || "price tracking started",
      s.low ? `lowest seen £${s.low.price.toFixed(2)} on ${cmfDay(s.low.day)}` : s.tracked > 1 && s.dir < 0 ? "lowest seen" : "",
      hit ? "at or below your target" : ""
    ].filter(Boolean).join(" · ");
  }

  browser.storage.local.get({ [key]: [], sealedTargets: {} }).then(s => {
    points = s[key]; targets = s.sealedTargets;
    paint();
    new MutationObserver(() => { if (!document.querySelector("#cmf-qtybar .cmf-hist")) paint(); })
      .observe(document.body, { childList: true, subtree: true });
    browser.storage.onChanged.addListener((c, area) => {
      if (area !== "local" || !(key in c || "sealedTargets" in c)) return;
      if (c[key]) points = c[key].newValue || [];
      if (c.sealedTargets) targets = c.sealedTargets.newValue || {};
      paint();
    });
  });
})();
