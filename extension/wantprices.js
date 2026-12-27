// Cardmarket Listing Filter — want list prices, totals and targets
// On a want list page (/Wants/<id>): a "Price" button per card finds the cheapest
// English offer that matches that want (its sets, minimum condition and foil
// setting), and "Check all" does every card and totals the list. You can set a
// target price per card; it's highlighted when the cheapest offer is at or below it.
// Prices are per card, including any VAT added on top, before P&P. The offers seen along
// the way also give the cheapest mix of sellers for the whole list and the sellers who
// have the most of it ("Where to buy").
// Nothing is fetched until you tap.

(() => {
  if (!/\/Wants\/\d+\/?$/.test(location.pathname)) return;
  const listId = location.pathname.match(/\/Wants\/(\d+)/)[1];

  const fmt = v => `£${v.toFixed(2)}`;

  const wants = () => cmfReadWants(document).map(w => ({ ...w, key: `${listId}|${w.link.pathname}|${w.sets.join("/")}` }));

  async function getDoc(u) {
    const res = await fetch(u.toString(), { credentials: "include" });
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    return !res.ok || cmfBlocked(res, doc) ? null : doc;
  }

  const cacheKey = w => `cmf-wp4:${w.key}:${w.minCond}:${w.foil}`;

  // ---- cheapest matching English offer for a want ----
  async function cheapest(w) {
    const ck = cacheKey(w);
    try { const c = JSON.parse(sessionStorage.getItem(ck) || "null"); if (c) return c; } catch {}
    // Let Cardmarket filter by condition and foil, so the 50 offers it returns are all
    // candidates. Every offer is still checked below, in case it ignores one of these.
    const u = new URL(w.link.href, location.href);
    const plain = new URL(u);
    plain.searchParams.set("language", "1");
    u.searchParams.set("language", "1");
    if (w.minCond < 6) u.searchParams.set("minCondition", w.minCond + 1);
    if (w.foil !== "Any") u.searchParams.set("isFoil", w.foil);
    u.searchParams.set("isSigned", "N");
    u.searchParams.set("isAltered", "N");
    let doc = await getDoc(u);
    if (doc && !doc.querySelector(".article-row")) {   // nothing at all: make sure it wasn't the filters
      await new Promise(r => setTimeout(r, 700));
      doc = await getDoc(plain);
    }
    if (!doc) return { error: "check" };
    // A want for one specific printing links to that printing's own page, whose
    // offers don't name a set (they're all that set): only check sets on card pages
    const checkSets = w.sets.length && !/\/Products\/Singles\//.test(w.link.pathname);
    let best = null;
    const offers = [];   // [seller, country, price incl. VAT, copies, VAT factor]
    const rows = doc.querySelectorAll(".article-row");
    for (const r of rows) {
      if (cmfCantBuy(r)) continue;   // seller won't sell/ship to you
      const labs = cmfLabelsOf(r);
      const low = labs.map(l => l.toLowerCase());
      if (low.some(l => /^(is )?(signed|altered)$/.test(l))) continue;   // never wanted
      if (checkSets && !labs.some(l => w.sets.includes(l))) continue;
      const ci = CMF_CONDS.findIndex(c => low.includes(c));
      if (ci > -1 && ci > w.minCond) continue;
      const isFoil = low.includes("foil");
      if ((w.foil === "Y" && !isFoil) || (w.foil === "N" && isFoil)) continue;
      const vat = cmfVatFactor(r);   // compare what you'd pay, including VAT added on top
      const price = cmfAddVat(cmfListedPrice(r), vat);
      if (isNaN(price)) continue;
      if (!best || price < best.price) best = { price, vat, set: labs.find(l => w.sets.includes(l)) || "", cond: ci > -1 ? CMF_CONDS[ci] : "" };
      const seller = cmfRowSeller(r);
      if (seller) offers.push([seller, cmfRowCountry(r), price, cmfRowStock(r) || 1, vat]);
    }
    offers.sort((a, b) => a[2] - b[2]);
    const out = best ? { ...best, offers } : { error: "none", more: rows.length >= 50 };
    try { sessionStorage.setItem(ck, JSON.stringify(out)); } catch {}
    return out;
  }

  // ---- UI ----
  let targets = {};
  const results = new Map();   // want key → result
  const boxes = new Map();     // want key → [box elements]

  function paint(w) {
    const r = results.get(w.key);
    const target = targets[w.key];
    for (const box of boxes.get(w.key) || []) {
      const out = box.querySelector(".cmf-wp-out");
      const btn = box.querySelector(".cmf-wp-btn");
      box.classList.toggle("cmf-wp-hit", !!(r && !r.error && target && r.price <= target));
      if (!r) { out.textContent = target ? `target ${fmt(target)}` : ""; continue; }
      btn.textContent = "↻";
      if (r.error === "check") out.textContent = "Cardmarket wants a human check — open any page, then retry";
      else if (r.error === "none") out.textContent = r.more ? "No matching English offer in the cheapest 50" : "No matching English offer";
      else {
        out.textContent = `${fmt(r.price)}${w.amount > 1 ? ` × ${w.amount} = ${fmt(r.price * w.amount)}` : ""}` +
          (target ? (r.price <= target ? ` · ✓ at/below your ${fmt(target)} target` : ` · target ${fmt(target)}`) : "");
        out.title = [r.set, r.cond, r.vat > 1 ? `incl. ${Math.round((r.vat - 1) * 100)}% VAT` : ""].filter(Boolean).join(" · ");
      }
    }
  }

  async function check(w, force) {
    if (force) { try { sessionStorage.removeItem(cacheKey(w)); } catch {} }
    (boxes.get(w.key) || []).forEach(b => (b.querySelector(".cmf-wp-out").textContent = "checking…"));
    try { results.set(w.key, await cheapest(w)); }
    catch { results.set(w.key, { error: "check" }); }
    paint(w);
    paintTotal();
  }

  function addBox(w) {
    if (w.el.querySelector(".cmf-wp")) return;
    const box = document.createElement("div");
    box.className = "cmf-wp";
    box.innerHTML = `<button type="button" class="cmf-wp-btn">Price</button><span class="cmf-wp-out"></span>
      <label class="cmf-wp-tgt" title="Your target price for this card">≤£<input type="number" min="0" step="0.01" inputmode="decimal"></label>`;
    const input = box.querySelector("input");
    if (targets[w.key]) input.value = targets[w.key];
    ["click", "mousedown", "touchstart"].forEach(ev => box.addEventListener(ev, e => e.stopPropagation()));
    box.querySelector(".cmf-wp-btn").onclick = e => { e.preventDefault(); check(w, results.has(w.key)); };
    input.onchange = () => {
      const v = parseFloat(input.value);
      if (v > 0) targets[w.key] = v; else delete targets[w.key];
      browser.storage.local.set({ wantTargets: targets });
      wants().filter(x => x.key === w.key).forEach(paint);
    };
    // Desktop: under the card name. Phone: in the item's header (always visible)
    const spot = w.el.tagName === "TR" ? w.el.querySelector("td.name") : (w.el.querySelector(".accordion-header") || w.el);
    spot.appendChild(box);
    if (!boxes.has(w.key)) boxes.set(w.key, []);
    boxes.get(w.key).push(box);
    paint(w);
  }

  let bar, checking = false;
  function buildBar() {
    if (document.getElementById("cmf-wpbar")) return;
    const anchor = document.querySelector("table.data-table") || document.querySelector(".accordion-item")?.parentElement;
    if (!anchor) return;
    bar = document.createElement("div");
    bar.id = "cmf-wpbar";
    bar.innerHTML = `<button type="button" class="cmf-wp-all">Check all prices</button><button type="button" class="cmf-wp-sellers" hidden>Where to buy ▾</button><span class="cmf-wp-total"></span><div class="cmf-wp-rank" hidden></div>`;
    anchor.before(bar);
    bar.querySelector(".cmf-wp-all").onclick = async e => {
      const btn = e.currentTarget;
      btn.disabled = checking = true;
      showSellers(false);
      const seen = new Set();
      const list = wants().filter(w => !seen.has(w.key) && seen.add(w.key));
      for (let i = 0; i < list.length; i++) {
        btn.textContent = `Checking ${i + 1} of ${list.length}…`;
        if (!results.has(list[i].key) || results.get(list[i].key).error) {
          await check(list[i]);
          if (results.get(list[i].key)?.error === "check") break;   // Cardmarket's bot check: stop politely
          await new Promise(r => setTimeout(r, 700));
        }
      }
      btn.disabled = false;
      btn.textContent = "Check all prices";
      checking = false;
      if ([...results.values()].some(r => r.offers)) showSellers(true);
    };
    bar.querySelector(".cmf-wp-sellers").onclick = () => showSellers(bar.querySelector(".cmf-wp-rank").hidden);
    paintTotal();
  }

  // ---- best sellers: who has the most of this list, and what it would cost from them ----
  // Built from the offers already fetched for the prices: no extra requests.
  const uniqueWants = () => { const seen = new Set(); return wants().filter(w => !seen.has(w.key) && seen.add(w.key)); };
  function rankSellers() {
    const sellers = new Map();
    for (const w of uniqueWants()) {
      const r = results.get(w.key);
      if (!r || r.error || !r.offers) continue;
      for (const [seller, country, price, copies, vat] of r.offers) {   // cheapest first
        if (!sellers.has(seller)) sellers.set(seller, { seller, country, vat, items: new Map(), cost: 0, cards: 0, extra: 0 });
        const s = sellers.get(seller);
        const item = s.items.get(w.key) || { w, n: 0, cost: 0 };
        const take = Math.min(copies, w.amount - item.n);
        if (take <= 0) continue;
        item.n += take; item.cost += take * price;
        s.items.set(w.key, item);
        s.cost += take * price; s.cards += take; s.extra += take * (price - r.price);
      }
    }
    for (const s of sellers.values()) {
      s.post = cmfPostage(s.country, s.cost, 1, s.vat, cmfCardGrams(s.cards));
      s.total = s.cost + (s.post || 0);
    }
    return [...sellers.values()].filter(s => s.items.size >= 2)
      .sort((a, b) => b.items.size - a.items.size || b.cards - a.cards || (a.post == null) - (b.post == null) || a.total - b.total);
  }

  // The cheapest mix of sellers for everything checked so far (wantmix.js)
  function bestMix() {
    const priced = uniqueWants().filter(w => results.get(w.key)?.offers);
    const found = cmfBestMix(priced.map(w => ({ amount: w.amount, offers: results.get(w.key).offers })));
    if (found) for (const p of [found.mix, found.simple])
      for (const o of p.orders) o.items = o.items.map(x => ({ w: priced[x.i], n: x.n, cost: x.cost }));
    return found;
  }

  // One seller: a line that opens to show the cards. `lead` is the bold start of the line.
  function sellerLine(s, lead, notes) {
    const [, lang, game] = location.pathname.split("/");
    const d = cmfEl("details"), sum = cmfEl("summary"), ap = approx([s]);
    sum.append(cmfEl("b", null, lead), ` · ${s.seller}${s.country ? ` (${s.country})` : ""} · `,
      cmfEl("b", null, `${s.post == null ? "" : ap}${fmt(s.total)}`),
      s.post == null ? " + P&P" : ` incl. ${ap}${fmt(s.post)} P&P`);
    const ul = cmfEl("ul");
    for (const { w, n, cost } of s.items)
      ul.appendChild(cmfEl("li", null, `${n}× ${w.name}${n < w.amount ? ` (you want ${w.amount})` : ""} · ${fmt(cost)}`));
    notes.forEach(t => ul.appendChild(cmfEl("li", "cmf-wp-dim", t)));
    const a = cmfEl("a", null, "Everything they have from this list");
    a.href = `/${lang}/${game}/Users/${encodeURIComponent(s.seller)}/Offers/Singles?idWantslist=${listId}`;
    const li = cmfEl("li"); li.appendChild(a); ul.appendChild(li);
    d.append(sum, ul);
    return d;
  }

  // ≈ only where an order is heavier than Cardmarket gives figures for
  const approx = orders => (orders.every(o => cmfCardGramsKnown(o.cards)) ? "" : "≈");
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  let drawing = 0;
  async function showSellers(open) {
    const box = document.querySelector("#cmf-wpbar .cmf-wp-rank");
    if (!box) return;
    box.hidden = !open;
    document.querySelector("#cmf-wpbar .cmf-wp-sellers").textContent = `Where to buy ${open ? "▴" : "▾"}`;
    const mine = ++drawing;
    if (!open) return;
    box.replaceChildren("Working out the cheapest mix of sellers…");
    await new Promise(r => setTimeout(r, 50));   // let that show first
    if (mine !== drawing) return;

    const found = bestMix(), all = uniqueWants();
    const wanted = all.reduce((n, w) => n + w.amount, 0);
    box.replaceChildren();
    if (found) {
      const { mix, simple } = found;
      const head = cmfEl("div", "cmf-wp-head");
      head.append("Cheapest mix: ", cmfEl("b", null, `${approx(mix.orders)}${fmt(mix.total)}`), ` for ${mix.cards} of ${plural(wanted, "card")} from ${plural(mix.orders.length, "seller")}, incl. VAT and P&P`);
      box.appendChild(head);
      const saved = simple.total - mix.total;
      if (simple.cards === mix.cards && saved >= 0.01)
        box.appendChild(cmfEl("div", "cmf-wp-dim", `${fmt(saved)} less than buying each card at its lowest price (${plural(simple.orders.length, "seller")}, ${approx(simple.orders)}${fmt(simple.total)} with P&P)`));
      mix.orders.forEach(o => box.appendChild(sellerLine(o, plural(o.cards, "card"), [])));
      const unchecked = all.filter(w => !results.has(w.key) || results.get(w.key).error === "check").length;
      if (unchecked) box.appendChild(cmfEl("div", "cmf-wp-dim", `${plural(unchecked, "card")} on the list not checked yet, so not counted here`));
    }
    const list = rankSellers();
    box.appendChild(cmfEl("div", "cmf-wp-head", list.length ? "Sellers with the most from this list" : "No seller has two or more of the cards checked so far"));
    for (const s of list.slice(0, 20))
      box.appendChild(sellerLine({ ...s, items: [...s.items.values()] }, `${s.items.size} of ${all.length}`,
        [s.extra >= 0.01 ? `${fmt(s.extra)} more than the cheapest offer for each, before P&P` : "The cheapest offer for every one of these"]));
    box.appendChild(cmfEl("div", "cmf-wp-dim", "From the cheapest 50 offers for each card, so sellers may have more than shown. VAT and P&P included; Cardmarket makes some sellers use dearer tracked post."));
  }

  function paintTotal() {
    const el = document.querySelector("#cmf-wpbar .cmf-wp-total");
    if (!el) return;
    const seen = new Set();
    const list = wants().filter(w => !seen.has(w.key) && seen.add(w.key));
    let total = 0, priced = 0, cards = 0, hits = 0;
    for (const w of list) {
      cards += w.amount;
      const r = results.get(w.key);
      if (r && !r.error) {
        total += r.price * w.amount; priced += w.amount;
        if (targets[w.key] && r.price <= targets[w.key]) hits++;
      }
    }
    document.querySelector("#cmf-wpbar .cmf-wp-sellers").hidden = !priced;
    if (!checking && !document.querySelector("#cmf-wpbar .cmf-wp-rank").hidden) showSellers(true);
    el.textContent = priced
      ? `Total ${fmt(total)} for ${priced} of ${cards} cards · cheapest English, matching your sets & condition, before P&P${hits ? ` · ${hits} at/below target` : ""}`
      : `${cards} cards · tap Price on a card, or Check all`;
  }

  function refresh() { buildBar(); wants().forEach(addBox); }

  browser.storage.local.get({ wantTargets: {} }).then(s => {
    targets = s.wantTargets || {};
    refresh();
    let t = null;
    new MutationObserver(muts => {
      if (muts.every(m => m.target.closest?.(".cmf-wp, #cmf-wpbar"))) return;
      clearTimeout(t); t = setTimeout(refresh, 200);
    }).observe(document.body, { childList: true, subtree: true });
  });
})();
