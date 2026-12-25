// Cardmarket Listing Filter — "Copy page info" button (options page, off by default)
// Copies a couple of offer rows (or, on the shopping cart, a couple of shipments), the page's VAT/footnote text and how the extension
// reads them, to paste into a chat when checking the live site's markup.
// Seller names, form tokens and want-list IDs are left out. Nothing is sent anywhere.

(() => {
  // A row's HTML without our own additions or anything personal
  function cleanRow(row) {
    const seller = cmfRowSeller(row);
    const c = row.cloneNode(true);
    c.querySelectorAll("[class^='cmf-'], [class*=' cmf-']").forEach(e => {
      if (/^(BUTTON|LABEL)$/.test(e.tagName) || e.matches(".cmf-each, .cmf-sw, .cmf-bs")) e.remove();
    });
    c.querySelectorAll("svg, script, style").forEach(e => e.replaceChildren());
    c.querySelectorAll("select").forEach(s => [...s.options].slice(2).forEach(o => o.remove()));
    c.querySelectorAll("input, button").forEach(i => i.hasAttribute("value") && i.setAttribute("value", "…"));
    for (const e of [c, ...c.querySelectorAll("*")])
      for (const a of [...e.attributes])
        if (/token|csrf|nonce/i.test(a.name)) e.setAttribute(a.name, "…");
    let html = c.outerHTML.replace(/\/Users\/[^/"'?#&\s]+/g, "/Users/SELLER").replace(/\s+/g, " ");
    if (seller) html = html.split(seller).join("SELLER");
    return html.slice(0, 6000);
  }

  // Short pieces of text outside the offers that mention VAT or start with a 1 marker
  function notes() {
    const hit = e => {
      const t = e.textContent.trim();
      return t.length > 3 && t.length < 500 && (/\bVAT\b/i.test(t) || /^(¹|\(?1\)?\s*[A-Za-z*])/.test(t));
    };
    const found = [...document.querySelectorAll("p, small, li, div, span, td, sup")]
      .filter(e => !e.closest(".article-row, header, nav, form, #cmf-pageinfo, #cmf-badge") && hit(e));
    return found.filter(e => ![...e.children].some(k => found.includes(k)))
      .slice(0, 10).map(e => e.outerHTML.replace(/\/Users\/[^/"'?#&\s]+/g, "/Users/SELLER").replace(/\s+/g, " ").slice(0, 900));
  }

  // Shopping cart: each seller's shipment block (items, shipping method and cost), with
  // seller names, form values and anything address-like left out
  const isCart = () => /\/ShoppingCart/i.test(location.pathname);
  function cleanBlock(el) {
    const c = el.cloneNode(true);
    c.querySelectorAll("svg, script, style, img").forEach(e => e.replaceChildren());
    c.querySelectorAll("address, [class*='address' i], [id*='address' i]").forEach(e => e.replaceWith("[address removed]"));
    c.querySelectorAll("input, button, textarea").forEach(i => { if (i.hasAttribute("value")) i.setAttribute("value", "…"); i.textContent = i.tagName === "TEXTAREA" ? "" : i.textContent; });
    for (const e of [c, ...c.querySelectorAll("*")])
      for (const a of [...e.attributes]) if (/token|csrf|nonce/i.test(a.name)) e.setAttribute(a.name, "…");
    let html = c.outerHTML.replace(/\/Users\/[^/"'?#&\s]+/g, "/Users/SELLER").replace(/\s+/g, " ");
    for (const a of el.querySelectorAll("a[href*='/Users/']")) { const n = a.textContent.trim(); if (n.length > 1) html = html.split(n).join("SELLER"); }
    return html.slice(0, 15000);
  }
  function collectCart() {
    const shipping = /shipping|postage|P&P/i;
    const blocks = [];
    for (const a of document.querySelectorAll("a[href*='/Users/']")) {
      if (a.closest("header, nav, #cmf-pageinfo")) continue;
      let el = a.parentElement;
      while (el && el !== document.body && !(shipping.test(el.textContent) && /[£€]\s?\d/.test(el.textContent) && el.querySelector("[class*='article' i], tr, li, [data-article-id]"))) el = el.parentElement;
      if (el && el !== document.body && !blocks.some(b => b.contains(el) || el.contains(b))) blocks.push(el);
      if (blocks.length >= 2) break;
    }
    return JSON.stringify({
      version: browser.runtime?.getManifest?.().version,
      page: location.pathname,
      width: innerWidth,
      shipments: blocks.map(cleanBlock),
      found: blocks.length ? undefined : "no shipment blocks found; first part of the page instead",
      fallback: blocks.length ? undefined : cleanBlock(document.querySelector("main") || document.body).slice(0, 12000)
    }, null, 1);
  }

  function collect() {
    if (isCart()) return collectCart();
    const u = new URL(location.href);
    if (u.searchParams.has("idWantslist")) u.searchParams.set("idWantslist", "ID");
    const rows = [...document.querySelectorAll(".article-row")];
    const marked = rows.filter(cmfHasVatMark);
    const sample = [...new Set([marked[0], rows.find(r => !marked.includes(r)), rows[0]])].filter(Boolean).slice(0, 2);
    return JSON.stringify({
      version: browser.runtime?.getManifest?.().version,
      page: (u.pathname + u.search).replace(/\/Wants\/\d+/, "/Wants/ID").replace(/\/Users\/[^/?]+/, "/Users/SELLER"),
      width: innerWidth,
      offers: rows.length,
      offersWithMark: marked.length,
      notes: notes(),
      rows: sample.map(r => ({ price: readRow(r).listed, vatFactor: cmfVatFactor(r), html: cleanRow(r) }))
    }, null, 1);
  }

  async function copy(btn) {
    const text = collect();
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = "Copied ✓ now paste it to Claude";
    } catch {
      // No clipboard access: show the text to copy by hand
      const box = btn.parentElement.querySelector("textarea") || document.createElement("textarea");
      box.readOnly = true; box.value = text;
      box.style.cssText = "display:block;width:100%;height:120px;margin-top:6px";
      btn.after(box); box.focus(); box.select();
      btn.textContent = "Select all below and copy";
    }
    setTimeout(() => (btn.textContent = "Copy page info"), 4000);
  }

  function add() {
    if (document.getElementById("cmf-pageinfo")) return;
    const bar = document.createElement("div");
    bar.id = "cmf-pageinfo";
    bar.style.cssText = "margin:8px";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.style.cssText = "background:#ffd34d;color:#1f3b73;border:0;border-radius:8px;padding:10px 14px;font-weight:700";
    btn.textContent = "Copy page info";
    btn.onclick = () => copy(btn);
    bar.appendChild(btn);
    if (isCart()) { (document.querySelector("main") || document.body).prepend(bar); return; }
    const first = document.querySelector(".article-row")?.parentElement;
    const anchor = first && (first.closest("table, .table, [class*='table']") || first);
    if (anchor) anchor.before(bar); else (document.querySelector("main") || document.body).appendChild(bar);
  }
  const show = on => { if (on) add(); else document.getElementById("cmf-pageinfo")?.remove(); };
  browser.storage.local.get({ showPageInfo: false }).then(s => show(s.showPageInfo));
  browser.storage.onChanged.addListener((c, area) => {
    if (area === "local" && "showPageInfo" in c) show(c.showPageInfo.newValue);
  });
})();
