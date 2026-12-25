// Cardmarket Listing Filter — "Wants only" filter
// Reads every want list on the logged-in account (/<lang>/<game>/Wants),
// and stores which cards and printings are on them so content.js can match offers.

(() => {
  const MAX_AGE = 12 * 60 * 60 * 1000; // refresh automatically after 12h
  const [, lang = "en", game = "Magic"] = location.pathname.split("/");
  const base = `${location.origin}/${lang}/${game}`;

  const normName = cmfCardName;

  async function getDoc(url) {
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return new DOMParser().parseFromString(await res.text(), "text/html");
  }

  async function refresh(onProgress) {
    const overview = await getDoc(`${base}/Wants`);
    const listNames = {};
    const listUrls = [...new Set([...overview.querySelectorAll("a[href]")]
      .map(a => {
        const u = new URL(a.getAttribute("href"), base + "/");
        const m = u.pathname.match(/\/Wants\/(\d+)\/?$/);
        if (m) {
          const t = a.textContent.replace(/\s+/g, " ").trim();
          const generic = /^(view|edit|delete|show|open|manage)\b|\/|^\d+$/i.test(t);
          if (t && !generic && t.length > (listNames[m[1]] || "").length) listNames[m[1]] = t;
        }
        return u;
      })
      .filter(u => /\/Wants\/\d+\/?$/.test(u.pathname))
      .map(u => u.origin + u.pathname))];
    if (!listUrls.length) {
      const loggedOut = !!overview.querySelector("form[action*='Login'], input[name='password'], input[type='password']");
      throw new Error(loggedOut ? "not logged in to Cardmarket" : "no want lists found");
    }

    const names = new Set();
    const entries = new Map();   // by printing: see wantmatch.js
    const listCounts = {};
    for (let i = 0; i < listUrls.length; i++) {
      onProgress?.(`Reading want list ${i + 1} of ${listUrls.length}…`);
      let url = listUrls[i];
      const listId = url.match(/\/Wants\/(\d+)/)[1];
      for (let pageGuard = 0; url && pageGuard < 20; pageGuard++) {
        const doc = await getDoc(url);
        if (pageGuard === 0) {
          // The list's own page carries its real name in the heading
          const heading = [...doc.querySelectorAll("h1, h2, .page-title")]
            .map(h => h.textContent.replace(/\s+/g, " ").trim())
            .find(t => t && !/^wants?( ?lists?)?$/i.test(t) && !/^(view|edit)\b/i.test(t) && t.length < 80);
          if (heading) listNames[listId] = heading;
        }
        doc.querySelectorAll("a[href*='/Products/Singles/'], a[href*='/Cards/']").forEach(a => {
          const n = normName(a.textContent);
          if (n && n.length > 1) { names.add(n); listCounts[listId] = (listCounts[listId] || 0) + 1; }
        });
        const read = cmfReadWants(doc);
        const found = read.length ? read.map(w => cmfWantEntry(w.name, w.link.getAttribute("href"), w.sets))
          : [...doc.querySelectorAll("a[href*='/Products/Singles/'], a[href*='/Cards/']")]
              .filter(a => normName(a.textContent).length > 1).map(a => cmfWantEntry(a.textContent, a.getAttribute("href")));
        found.forEach(e => entries.set(JSON.stringify(e), e));
        // follow pagination inside a long list, if any
        const next = [...doc.querySelectorAll("a[href]")].find(a =>
          /next|chevron-right|›|»/i.test((a.getAttribute("aria-label") || "") + a.innerHTML) &&
          new URL(a.getAttribute("href"), url).pathname === new URL(url).pathname &&
          new URL(a.getAttribute("href"), url).search !== new URL(url).search);
        url = next ? new URL(next.getAttribute("href"), url).toString() : null;
        await new Promise(r => setTimeout(r, 400)); // be polite
      }
    }
    const listsInfo = listUrls.map(u => {
      const id = u.match(/\/Wants\/(\d+)/)[1];
      return { id, name: listNames[id] || `List ${id}`, count: listCounts[id] || 0 };
    });
    const wants = { names: [...names], entries: [...entries.values()], lists: listUrls.length, listsInfo, updated: Date.now() };
    await browser.storage.local.set({ wants });
    return wants;
  }

  // ---------- UI: a chip in the Presets bar ----------
  let busy = false;
  // There can be more than one bar (sidebar + phone pop-up): update every info line
  const setInfo = (text, warn) => document.querySelectorAll(".cmf-w-info").forEach(i => {
    i.textContent = text;
    if (warn !== undefined) i.classList.toggle("cmf-p-warn", warn);
  });

  function describe(w) {
    if (!w) return "Wants not loaded yet";
    const mins = Math.round((Date.now() - w.updated) / 60000);
    const age = mins < 60 ? `${mins} min ago` : `${Math.round(mins / 60)} h ago`;
    return `${w.names.length} card${w.names.length === 1 ? "" : "s"} from ${w.lists} list${w.lists === 1 ? "" : "s"} · updated ${age}`;
  }

  async function ensureFresh(force) {
    if (busy) return;
    const { wants } = await browser.storage.local.get("wants");
    if (!force && wants && Date.now() - wants.updated < MAX_AGE) { setInfo(describe(wants)); return; }
    busy = true;
    try {
      const w = await refresh(msg => setInfo(msg));
      setInfo(describe(w), false);
    } catch (e) {
      setInfo(`Couldn't read want lists: ${e.message}`, true);
    } finally { busy = false; }
  }

  async function addChip(bar) {
    if (bar.querySelector(".cmf-w-chip")) return;
    let quick = bar.querySelector(".cmf-p-quick");
    if (!quick) {
      quick = document.createElement("div");
      quick.className = "cmf-p-row cmf-p-quick";
      bar.querySelector(".cmf-p-row").after(quick);
    }
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "cmf-p-chip cmf-w-chip";
    const refreshBtn = document.createElement("button");
    refreshBtn.type = "button";
    refreshBtn.className = "cmf-p-chip";
    refreshBtn.textContent = "↻";
    refreshBtn.title = "Re-read want lists";
    const info = document.createElement("div");
    info.className = "cmf-p-status cmf-w-info";
    quick.append(chip, refreshBtn);
    quick.after(info);

    const activeRow = document.createElement("div");
    activeRow.className = "cmf-p-row cmf-w-active";
    const lbl = document.createElement("span");
    lbl.textContent = "Active want list";
    const activeSel = document.createElement("select");
    activeSel.className = "cmf-w-activesel";
    activeRow.append(lbl, activeSel);
    info.after(activeRow);

    const fillActive = async () => {
      const { wants: w, activeWantList } = await browser.storage.local.get(["wants", "activeWantList"]);
      const lists = w?.listsInfo || [];
      activeSel.innerHTML = "";
      const none = document.createElement("option");
      none.value = ""; none.textContent = lists.length ? "— choose —" : "Tap ↻ to load your lists";
      activeSel.appendChild(none);
      for (const l of lists) {
        const o = document.createElement("option");
        o.value = l.id; o.textContent = l.name;
        activeSel.appendChild(o);
      }
      const match = activeWantList && lists.find(l => l.id === activeWantList.id);
      activeSel.value = match ? match.id : "";
      if (match && match.name !== activeWantList.name) browser.storage.local.set({ activeWantList: { id: match.id, name: match.name } });
    };
    activeSel.onchange = () => {
      const opt = activeSel.selectedOptions[0];
      browser.storage.local.set({ activeWantList: activeSel.value ? { id: activeSel.value, name: opt.textContent } : null });
    };
    fillActive();
    browser.storage.onChanged.addListener((c, area) => { if (area === "local" && "wants" in c) fillActive(); });


    const { wantsOnly = false, wants } = await browser.storage.local.get(["wantsOnly", "wants"]);
    const paint = on => { chip.textContent = `Wants only: ${on ? "On" : "Off"}`; chip.classList.toggle("cmf-p-on", on); };
    paint(wantsOnly);
    info.textContent = describe(wants);
    if (wantsOnly) ensureFresh(false);
    // Older saved data has no list names or printings yet: fetch them once
    if (wants && (!wants.entries || !wants.listsInfo || wants.listsInfo.some(l => /^(view|edit)\b|\//i.test(l.name) || l.count === undefined))) ensureFresh(true);

    chip.onclick = async () => {
      const { wantsOnly: cur = false } = await browser.storage.local.get("wantsOnly");
      const on = !cur;
      paint(on);
      if (on) await ensureFresh(false);
      await browser.storage.local.set({ wantsOnly: on });
    };
    refreshBtn.onclick = () => ensureFresh(true);
  }

  const tryAdd = () => document.querySelectorAll("#cmf-presets").forEach(bar => {
    // skip dead copies made by the phone pop-up (presets.js replaces them)
    if (!bar.querySelector(".cmf-p-list")?.options.length && bar.querySelector(".cmf-w-chip")) return;
    addChip(bar);
  });
  tryAdd();
  new MutationObserver(tryAdd).observe(document.documentElement, { childList: true, subtree: true });
})();
