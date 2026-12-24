// Cardmarket Listing Filter — want list prices, totals and targets
// On a want list page (/Wants/<id>): a "Price" button per card finds the cheapest
// English offer that matches that want (its sets, minimum condition and foil
// setting), and "Check all" does every card and totals the list. You can set a
// target price per card; it's highlighted when the cheapest offer is at or below it.
// Prices are per card, including any VAT added on top, before P&P. Nothing is fetched until you tap.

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

  if (!/\/Wants\/\d+\/?$/.test(location.pathname)) return;
  const listId = location.pathname.match(/\/Wants\/(\d+)/)[1];

  const CONDS = ["mint", "near mint", "excellent", "good", "light played", "played", "poor"];
  const ABBR = { MT: 0, NM: 1, EX: 2, GD: 3, LP: 4, PL: 5, PO: 6 };

  const money = t => {
    const m = (t || "").match(/[£€$]\s?\d[\d.,]*|\d[\d.,]*\s?[£€$]/);
    if (!m) return NaN;
    let v = m[0].replace(/[^\d.,]/g, "");
    const d = Math.max(v.lastIndexOf(","), v.lastIndexOf("."));
    if (d > -1 && v.length - d - 1 <= 2) v = v.slice(0, d).replace(/[.,]/g, "") + "." + v.slice(d + 1);
    else v = v.replace(/[.,]/g, "");
    return parseFloat(v);
  };
  const labelsOf = el => [...el.querySelectorAll("[aria-label],[data-bs-original-title],[title]")]
    .map(e => (e.getAttribute("aria-label") || e.getAttribute("data-bs-original-title") || e.getAttribute("title") || "").trim());
  const fmt = v => `£${v.toFixed(2)}`;

  // ---- read one want (desktop table row or phone accordion item) ----
  function readWant(el) {
    const link = el.querySelector("a[href*='/Cards/'], a[href*='/Products/Singles/']");
    if (!link) return null;
    const desktop = el.tagName === "TR";
    const cells = desktop ? [...el.children] : [];
    const amount = parseInt((desktop ? el.querySelector("td.amount") : el.querySelector(".want-amount"))?.textContent || "1", 10) || 1;
    // Sets: the icons in the expansion cell / the "Expansion" entry
    let setBox = desktop ? el.querySelector("td.expansion") : null;
    let condText = desktop ? el.querySelector("td.condition")?.textContent : "";
    let foilText = desktop ? (cells[7]?.textContent || "") : "";
    if (!desktop) {
      const dts = [...el.querySelectorAll(".wants-descriptionList dt")];
      const dd = name => dts.find(t => new RegExp(`^${name}`, "i").test(t.textContent.trim()))?.nextElementSibling;
      setBox = dd("Expansion");
      condText = dd("Min. Condition")?.textContent || "";
      const fd = dd("Foil");
      foilText = fd ? (fd.textContent + " " + labelsOf(fd).join(" ")) : "";
    }
    const sets = setBox ? labelsOf(setBox).filter(Boolean) : [];
    // Page text runs together ("≥EXExcellent"): look for the full name first
    const ct = (condText || "").toLowerCase();
    const full = ["light played", "near mint", "excellent", "played", "mint", "good", "poor"].find(n => ct.includes(n));
    const cm = (condText || "").match(/(MT|NM|EX|GD|LP|PL|PO)/);
    const minCond = full ? CONDS.indexOf(full) : cm ? ABBR[cm[1]] : 6;
    const foil = /\bY\b|yes/i.test(foilText.trim()) ? "Y" : /^\s*N\s*$|no/i.test(foilText.trim()) ? "N" : "Any";
    const name = link.textContent.trim();
    return { el, link, name, amount, sets, minCond, foil, key: `${listId}|${link.pathname}|${sets.join("/")}` };
  }

  function wants() {
    const rows = [...document.querySelectorAll("table.data-table tbody tr")];
    const items = [...document.querySelectorAll(".accordion-item")].filter(i => i.querySelector(".wants-descriptionList"));
    return [...rows, ...items].map(readWant).filter(Boolean);
  }

  // ---- cheapest matching English offer for a want ----
  async function cheapest(w) {
    const u = new URL(w.link.href, location.href);
    u.searchParams.set("language", "1");
    const ck = `cmf-wp3:${w.key}:${w.minCond}:${w.foil}`;
    try { const c = JSON.parse(sessionStorage.getItem(ck) || "null"); if (c) return c; } catch {}
    const res = await fetch(u.toString(), { credentials: "include" });
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    if (!res.ok || /just a moment/i.test(doc.title)) return { error: "check" };
    // A want for one specific printing links to that printing's own page, whose
    // offers don't name a set (they're all that set): only check sets on card pages
    const checkSets = w.sets.length && !/\/Products\/Singles\//.test(w.link.pathname);
    let best = null;
    for (const r of doc.querySelectorAll(".article-row")) {
      if (cmfCantBuy(r)) continue;   // seller won't sell/ship to you
      const labs = labelsOf(r);
      const low = labs.map(l => l.toLowerCase());
      if (low.some(l => /^(is )?(signed|altered)$/.test(l))) continue;   // never wanted
      if (checkSets && !labs.some(l => w.sets.includes(l))) continue;
      const ci = CONDS.findIndex(c => low.includes(c));
      if (ci > -1 && ci > w.minCond) continue;
      const isFoil = low.includes("foil");
      if ((w.foil === "Y" && !isFoil) || (w.foil === "N" && isFoil)) continue;
      const listed = [...r.querySelectorAll(".price-container, .color-primary")].map(e => money(cmfPriceText(e))).find(v => !isNaN(v));
      if (listed == null) continue;
      const vat = cmfVatFactor(r);   // compare what you'd pay, including VAT added on top
      const price = Math.round(listed * vat * 100) / 100;
      if (!best || price < best.price) best = { price, vat, set: labs.find(l => w.sets.includes(l)) || "", cond: ci > -1 ? CONDS[ci] : "" };
    }
    const out = best || { error: "none" };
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
      else if (r.error === "none") out.textContent = "No matching English offer in the cheapest 50";
      else {
        out.textContent = `${fmt(r.price)}${w.amount > 1 ? ` × ${w.amount} = ${fmt(r.price * w.amount)}` : ""}` +
          (target ? (r.price <= target ? ` · ✓ at/below your ${fmt(target)} target` : ` · target ${fmt(target)}`) : "");
        out.title = [r.set, r.cond, r.vat > 1 ? `incl. ${Math.round((r.vat - 1) * 100)}% VAT` : ""].filter(Boolean).join(" · ");
      }
    }
  }

  async function check(w, force) {
    if (force) { try { sessionStorage.removeItem(`cmf-wp3:${w.key}:${w.minCond}:${w.foil}`); } catch {} }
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

  let bar;
  function buildBar() {
    if (document.getElementById("cmf-wpbar")) return;
    const anchor = document.querySelector("table.data-table") || document.querySelector(".accordion-item")?.parentElement;
    if (!anchor) return;
    bar = document.createElement("div");
    bar.id = "cmf-wpbar";
    bar.innerHTML = `<button type="button" class="cmf-wp-all">Check all prices</button><span class="cmf-wp-total"></span>`;
    anchor.before(bar);
    bar.querySelector(".cmf-wp-all").onclick = async e => {
      const btn = e.currentTarget;
      btn.disabled = true;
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
    };
    paintTotal();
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
