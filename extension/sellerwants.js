// Cardmarket Listing Filter — "does this seller have my wants?"
// On any offer, a small ♥? button next to the seller's name asks Cardmarket, for
// each of your (non-empty) want lists, which of that seller's singles match it
// (the same want-list filter as the Wants only feature), and shows the total.
// Nothing is fetched until you tap; results are remembered for the session.

(() => {
  // Not on a seller's own pages (Wants only already covers those)
  if (/\/Users\//i.test(location.pathname)) return;
  const [, lang = "en", game = "Magic"] = location.pathname.split("/");

  async function sellerWants(seller) {
    const ck = `cmf-sw2:${seller}`;
    try { const c = JSON.parse(sessionStorage.getItem(ck) || "null"); if (c) return c; } catch {}
    const { wants } = await browser.storage.local.get("wants");
    const lists = (wants?.listsInfo || []).filter(l => l.count !== 0);
    if (!lists.length) return { error: "nolists" };
    const found = new Set();
    let allHits = null;   // the seller's singles without any filter, fetched only if needed
    for (const l of lists) {
      const u = new URL(`/${lang}/${game}/Users/${encodeURIComponent(seller)}/Offers/Singles`, location.origin);
      u.searchParams.set("idWantslist", l.id);
      const res = await fetch(u.toString(), { credentials: "include" });
      const doc = new DOMParser().parseFromString(await res.text(), "text/html");
      if (!res.ok || cmfBlocked(res, doc)) return { error: "check" };
      const hits = cmfHits(doc);
      if (hits > 20) {   // suspiciously many: has the list been emptied, so the filter was ignored?
        if (allHits == null) {
          await new Promise(r => setTimeout(r, 300));
          const rAll = await fetch(u.origin + u.pathname, { credentials: "include" });
          const dAll = new DOMParser().parseFromString(await rAll.text(), "text/html");
          if (!rAll.ok || cmfBlocked(rAll, dAll)) return { error: "check" };
          allHits = cmfHits(dAll) ?? 0;
        }
        if (cmfListIgnored(allHits, hits)) continue;
      }
      const add = d => d.querySelectorAll(".article-row").forEach(r => found.add(r.id || r.textContent.trim().slice(0, 120)));
      add(doc);
      // More than one page of matches for this list: fetch the rest (up to 5 pages)
      const pages = Math.min(5, +((doc.body.textContent.match(/Page\s+1\s+of\s+(\d+)/i) || [])[1] || 1));
      for (let p = 2; p <= pages; p++) {
        u.searchParams.set("site", p);
        await new Promise(r => setTimeout(r, 300));
        const r2 = await fetch(u.toString(), { credentials: "include" });
        add(new DOMParser().parseFromString(await r2.text(), "text/html"));
      }
      await new Promise(r => setTimeout(r, 300));
    }
    const out = { count: found.size, lists: lists.length };
    try { sessionStorage.setItem(ck, JSON.stringify(out)); } catch {}
    return out;
  }

  function addButtons() {
    for (const row of document.querySelectorAll(".article-row")) {
      if (row.querySelector(".cmf-sw")) continue;
      const a = [...row.querySelectorAll("a[href*='/Users/']")].find(x => x.textContent.trim());
      if (!a) continue;
      const seller = decodeURIComponent(a.pathname.split("/Users/")[1].split("/")[0]);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cmf-sw";
      btn.textContent = "♥?";
      btn.title = `How many of your wants does ${seller} have?`;
      btn.onclick = async e => {
        e.preventDefault(); e.stopPropagation();
        btn.disabled = true; btn.textContent = "…";
        try {
          const r = await sellerWants(seller);
          if (r.error === "nolists") { btn.textContent = "♥ load wants first"; btn.title = "Open a Singles page and tap ↻ next to Wants only"; }
          else if (r.error === "check") { btn.textContent = "♥ retry"; btn.title = "Cardmarket wants a human check — open any page, then retry"; }
          else {
            const link = document.createElement("a");
            link.className = "cmf-sw cmf-sw-res" + (r.count ? " cmf-sw-has" : "");
            link.href = `/${lang}/${game}/Users/${encodeURIComponent(seller)}/Offers/Singles`;
            link.textContent = r.count ? `♥ ${r.count} of your wants` : "♥ none of your wants";
            link.title = r.count ? "Open their singles (turn on Wants only to see just these)" : `Checked ${r.lists} want lists`;
            btn.replaceWith(link);
            return;
          }
        } catch { btn.textContent = "♥ retry"; }
        btn.disabled = false;
      };
      a.after(btn);
    }
  }

  addButtons();
  let t = null;
  new MutationObserver(muts => {
    if (muts.every(m => m.target.closest?.(".cmf-sw"))) return;
    clearTimeout(t); t = setTimeout(addButtons, 200);
  }).observe(document.body, { childList: true, subtree: true });
})();
