// Cardmarket Listing Filter — "Copy page info" button (options page, off by default)
// Copies a couple of offer rows, the page's VAT/footnote text and how the extension
// reads them, to paste into a chat when checking the live site's markup.
// On the basket page: products, amounts and postage lines only.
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

  // The basket: only products, amounts and lines about postage, money or weight, to
  // check postage against. Addresses, names and everything else on the page are left out.
  function basket() {
    const main = document.querySelector("main") || document.body;
    const skip = "header, nav, footer, address, [class*='address' i], [id*='address' i], script, style, #cmf-pageinfo";
    const names = [...main.querySelectorAll("a[href*='/Users/']")].map(a => a.textContent.trim()).filter(t => t.length > 1);
    const tidy = t => names.reduce((s, n) => s.split(n).join("SELLER"), t.replace(/\s+/g, " ").trim());
    const wanted = /[£€]\s?\d|\d\s?€|\d\s?(k?g)\b|\b(letter|parcel|tracked|registered|insured|shipping|postage|weight|VAT|total)\b/i;
    const lines = [];
    for (const e of main.querySelectorAll("*")) {
      if (e.closest(skip) || lines.length >= 150) continue;
      if (e.matches("a[href*='/Products/']")) { lines.push("PRODUCT " + new URL(e.href).pathname); continue; }
      if (e.matches("input[type=number], select")) {
        const v = e.matches("select") ? e.selectedOptions[0]?.textContent : e.value;
        if (/^\s*\d{1,3}\s*$/.test(v || "")) lines.push("AMOUNT " + v.trim());
        continue;
      }
      const own = tidy([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
      if (own && own.length < 160 && !own.includes("@") && (wanted.test(own) || /^\d{1,3}\s?[x×]?$/i.test(own))) lines.push(own);
    }
    return lines.filter((l, i) => l !== lines[i - 1]);
  }

  function collect() {
    if (/\/ShoppingCart/i.test(location.pathname))
      return JSON.stringify({ version: browser.runtime?.getManifest?.().version, page: "basket", lines: basket() }, null, 1);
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
