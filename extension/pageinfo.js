// Cardmarket Listing Filter — "Copy page info" button (options page, off by default)
// Copies a couple of offer rows, the page's VAT/footnote text and how the extension
// reads them, to paste into a chat when checking the live site's markup.
// Seller names, form tokens and want-list IDs are left out. Nothing is sent anywhere.

(() => {
  // A row's HTML without our own additions or anything personal
  function cleanRow(row) {
    const seller = row.querySelector("a[href*='/Users/']")?.textContent.trim();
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

  function collect() {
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
