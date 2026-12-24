// Cardmarket Listing Filter — saved filter presets
// Adds a "Presets" bar to the top of Cardmarket's own filter form.
// A preset = a snapshot of the form's fields + an optional rule
// "select every expansion whose name contains <text>" (e.g. "Extras"),
// evaluated fresh each time so new Extras sets are picked up automatically.

(() => {
  const NO_TOKENS = ["Token", "Tip Card"];   // tokens and art cards
  const EVERYTHING = { name: "Everything", fields: {}, expansionContains: "", reset: true, auto: false, excludeRarities: NO_TOKENS };
  const SEED = [EVERYTHING, { name: "All Extras", fields: {}, expansionContains: "Extras", auto: false, excludeRarities: NO_TOKENS }];
  const SKIP_NAME = /token|csrf|_nonce/i;

  // ---------- find the form ----------
  function labelTextFor(el) {
    if (el.id) {
      const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (l) return l.textContent;
    }
    const wrap = el.closest("label, .form-group, .filter-group, .mb-2, .mb-3, div");
    return wrap ? wrap.textContent.slice(0, 80) : "";
  }

  function findExpansionSelect(root) {
    const sels = [...root.querySelectorAll("select")];
    return sels.find(s => /expansion/i.test(s.name + " " + s.id)) ||
           sels.find(s => /expansion/i.test(labelTextFor(s))) || null;
  }

  // A select picked out by name/id or by its nearby label (e.g. "Foil?")
  function findSelectBy(root, re) {
    const sels = [...root.querySelectorAll("select")];
    return sels.find(s => re.test(s.name + " " + s.id)) ||
      sels.find(s => {
        if (s.id) {
          const l = document.querySelector(`label[for="${CSS.escape(s.id)}"]`);
          if (l && re.test(l.textContent)) return true;
        }
        let p = s.parentElement;
        for (let i = 0; i < 3 && p; i++, p = p.parentElement) {
          const txt = p.textContent.replace(s.textContent, "");
          if (txt.length < 60 && re.test(txt)) return true;
        }
        return false;
      }) || null;
  }

  const QUICK = [
    { label: "Foil", re: /foil/i }
  ];
  // Always forced to "No" whenever the form is submitted
  const ALWAYS_NO = [/signed/i, /altered/i];

  function forceNo(form) {
    for (const re of ALWAYS_NO) {
      const sel = findSelectBy(form, re);
      if (!sel || sel.multiple) continue;
      const no = [...sel.options].find(o => /^\s*no\s*$/i.test(o.text));
      if (no && sel.value !== no.value) { sel.value = no.value; fire(sel); }
    }
  }

  const clean = t => t.replace(/\s*\(\d[\d.,]*\)\s*$/, "").trim();

  function findFilterForm() {
    for (const f of document.forms) {
      if (findExpansionSelect(f)) return f;
    }
    for (const f of document.forms) {
      if (/expansion/i.test(f.textContent) && /rarity|condition/i.test(f.textContent)) return f;
    }
    return null;
  }

  // ---------- snapshot / restore ----------
  function namedFields(form) {
    return [...form.elements].filter(e =>
      e.name && !SKIP_NAME.test(e.name) && !["submit", "button", "reset", "file"].includes(e.type));
  }

  function snapshot(form, skipEl) {
    const out = {};
    for (const el of namedFields(form)) {
      if (el === skipEl) continue;
      if (el.type === "checkbox" || el.type === "radio") {
        (out[el.name] ||= { checked: [] });
        if (el.checked) out[el.name].checked.push(el.value);
      } else if (el.tagName === "SELECT" && el.multiple) {
        out[el.name] = { multi: [...el.selectedOptions].map(o => o.value) };
      } else {
        out[el.name] = { value: el.value };
      }
    }
    return out;
  }

  function fire(el) {
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function restore(form, fields) {
    for (const el of namedFields(form)) {
      const v = fields[el.name];
      if (!v) continue;
      if (v.checked) el.checked = v.checked.includes(el.value);
      else if (v.multi) [...el.options].forEach(o => (o.selected = v.multi.includes(o.value)));
      else el.value = v.value;
      fire(el);
    }
  }

  // Put every filter back to its first/blank option (All, Any, empty price…)
  function resetForm(form) {
    for (const el of namedFields(form)) {
      if (el.type === "hidden") continue;
      if (/sort/i.test(el.name + " " + el.id)) continue;   // keep your chosen sort order
      if (el.type === "checkbox" || el.type === "radio") el.checked = false;
      else if (el.tagName === "SELECT" && el.multiple) {
        [...el.options].forEach(o => (o.selected = false));
        const all = [...el.options].find(o => !o.value);
        if (all) all.selected = true;
      } else if (el.tagName === "SELECT") {
        const opts = [...el.options];
        const isCond = /condition/i.test(el.name + " " + el.id) || /condition/i.test(labelTextFor(el).slice(0, 40));
        const pick =
          (isCond && (opts.find(o => /poor/i.test(o.text)) || opts[opts.length - 1])) || // lowest condition = no limit
          opts.find(o => o.value === "") ||
          opts.find(o => /^\s*(any|all)\b/i.test(o.text)) ||
          opts[0];
        el.value = pick.value;
      }
      else el.value = "";
      fire(el);
    }
  }

  function applyExpansionRule(sel, text) {
    const t = text.trim().toLowerCase();
    let n = 0;
    if (sel.multiple) {
      for (const o of sel.options) {
        o.selected = !!o.value && o.text.toLowerCase().includes(t);
        if (o.selected) n++;
      }
    } else {
      // Single-choice dropdown: can only pick one, so take the first match.
      const o = [...sel.options].find(o => o.value && o.text.toLowerCase().includes(t));
      if (o) { sel.value = o.value; n = 1; }
    }
    fire(sel);
    return n;
  }

  // Remember which preset produced the next page, so it shows as selected after reload
  let pendingPreset = null;
  const normSearch = q => [...new URLSearchParams(q)].map(([k, v]) => k + "=" + v).sort().join("&");
  function rememberPreset(search) {
    try {
      if (pendingPreset) sessionStorage.setItem("cmf-preset", JSON.stringify({ name: pendingPreset, search, at: Date.now() }));
      else sessionStorage.removeItem("cmf-preset");
    } catch {}
    pendingPreset = null;
  }
  function activePresetName() {
    try {
      const st = JSON.parse(sessionStorage.getItem("cmf-preset") || "null");
      if (!st) return null;
      if (normSearch(st.search) === normSearch(location.search)) return st.name;
      // Cardmarket may tidy the address on the way; accept the page we just navigated to
      if (Date.now() - st.at < 20000) {
        sessionStorage.setItem("cmf-preset", JSON.stringify({ ...st, search: location.search, at: 0 }));
        return st.name;
      }
    } catch {}
    return null;
  }

  function submit(form) {
    forceNo(form);
    if ((form.method || "get").toLowerCase() === "get") {
      const params = new URLSearchParams();
      // idWantslist is left out: Wants only handles want lists itself, and a leftover
      // value would keep the page stuck on one want list
      for (const [k, v] of new FormData(form)) if (v !== "" && !SKIP_NAME.test(k) && !/wantslist/i.test(k)) params.append(k, v);
      const url = new URL(form.getAttribute("action") || location.pathname, location.href);
      url.search = params.toString();
      rememberPreset(url.search);
      location.href = url.toString();
    } else if (form.requestSubmit) {
      rememberPreset("");
      form.requestSubmit();
    } else {
      form.submit();
    }
  }

  // ---------- storage ----------
  async function loadPresets() {
    const { presets } = await browser.storage.local.get("presets");
    if (!Array.isArray(presets)) {
      await browser.storage.local.set({ presets: SEED, seededEverything: true, seededNoTokens: true });
      return structuredClone(SEED);
    }
    // Add "Everything" once for people who already had presets saved
    const { seededEverything } = await browser.storage.local.get("seededEverything");
    if (!seededEverything) {
      if (!presets.some(p => p.name === EVERYTHING.name)) presets.unshift(structuredClone(EVERYTHING));
      await browser.storage.local.set({ presets, seededEverything: true });
    }
    // Add the token / art-card exclusion to the built-in presets once
    const { seededNoTokens } = await browser.storage.local.get("seededNoTokens");
    if (!seededNoTokens) {
      presets.forEach(p => { if ((p.name === "Everything" || p.name === "All Extras") && !p.excludeRarities) p.excludeRarities = NO_TOKENS; });
      await browser.storage.local.set({ presets, seededNoTokens: true });
    }
    return presets;
  }
  const savePresets = p => browser.storage.local.set({ presets: p });

  // ---------- apply ----------
  async function applyPreset(form, preset, statusEl) {
    pendingPreset = preset.name;
    if (preset.reset) resetForm(form);
    restore(form, preset.fields || {});
    if (preset.expansionContains) {
      const sel = findExpansionSelect(form);
      if (!sel) { say(statusEl, "Couldn't find the Expansion list — tap ? and send Claude the copied info.", true); return; }
      const n = applyExpansionRule(sel, preset.expansionContains);
      if (!n) { say(statusEl, `No expansions contain "${preset.expansionContains}".`, true); return; }
      if (!sel.multiple && n === 1) say(statusEl, "This page only allows one expansion at a time — picked the first match.", true);
    }
    if (preset.excludeRarities?.length) {
      const rar = findSelectBy(form, /rarity/i);
      if (rar && rar.multiple) {
        const ex = preset.excludeRarities.map(x => x.toLowerCase());
        for (const o of rar.options) {
          const t = clean(o.text).toLowerCase();
          o.selected = !!o.value && !/^all$/i.test(t) && !ex.some(x => t === x || t.startsWith(x));
        }
        fire(rar);
      }
    }
    sessionStorage.setItem("cmf-applied:" + location.pathname, "1");
    setTimeout(() => submit(form), 0);
  }

  function say(el, msg, warn) {
    el.textContent = msg;
    el.classList.toggle("cmf-p-warn", !!warn);
  }

  // ---------- UI ----------
  // Cardmarket's phone layout opens the filters by copying the panel's HTML into a
  // pop-up, which also copies our bar without its buttons working. So: every
  // filter form (sidebar or pop-up) gets its own live bar, dead copies are removed,
  // and a bar is rebuilt whenever the page redraws the form.
  const building = new WeakSet();   // forms with a build in progress
  const liveBars = new WeakSet();   // bars we created (copies are not in here)
  let autoTried = false;
  async function build(form) {
    if (building.has(form)) return;
    const existing = form.querySelector("#cmf-presets");
    if (existing && liveBars.has(existing)) return;
    building.add(form);
    try { await buildBar(form, existing); } finally { building.delete(form); }
  }
  async function buildBar(form, deadCopy) {
    deadCopy?.remove();
    form.classList.remove("cmf-takeover");
    let presets = await loadPresets();

    const bar = document.createElement("div");
    bar.id = "cmf-presets";
    liveBars.add(bar);
    bar.innerHTML = `
      <div class="cmf-p-row">
        <strong>Presets</strong>
        <select class="cmf-p-list"></select>
        <button type="button" class="cmf-p-apply">Apply</button>
        <button type="button" class="cmf-p-more" title="Manage">⋯</button>
      </div>
      <div class="cmf-p-row cmf-p-quick"></div>
      <div class="cmf-p-manage" hidden>
        <div class="cmf-p-row">
          <input class="cmf-p-name" placeholder="Preset name">
          <input class="cmf-p-exp" placeholder="Expansion contains (optional, e.g. Extras)">
        </div>
        <div class="cmf-p-row">
          <button type="button" class="cmf-p-save">Save current filters</button>
          <button type="button" class="cmf-p-auto">Make default</button>
          <button type="button" class="cmf-p-del">Delete</button>
          <button type="button" class="cmf-p-diag" title="Copy form info for troubleshooting">?</button>
        </div>
        <div class="cmf-p-hint">Tap "All filters" to set up anything not on the bar, then save — saving keeps every filter currently set. "Default" applies itself automatically when you open an offers page with no filters.</div>
      </div>
      <div class="cmf-p-row cmf-p-sortrow" hidden>
        <span class="cmf-p-label">Sort by</span>
        <select class="cmf-p-sort"></select>
      </div>
      <div class="cmf-p-row"><button type="button" class="cmf-p-allf">All filters ▾</button></div>
      <div class="cmf-p-status"></div>`;
    form.prepend(bar);

    // ----- This bar replaces Cardmarket's Filter/Wants panel -----
    // The original fields stay in the page (hidden) so presets can still drive them;
    // "All filters" shows them again for one-off tweaks or saving a new preset.
    const tabs = (() => {
      let p = form.parentElement;
      for (let i = 0; i < 5 && p; i++, p = p.parentElement) {
        const t = [...p.querySelectorAll(".nav, .nav-tabs, [role='tablist'], ul")]
          .find(n => !n.contains(form) && /filter/i.test(n.textContent) && /wants/i.test(n.textContent) && n.textContent.length < 200);
        if (t) return t;
      }
      return null;
    })();
    const allBtn = bar.querySelector(".cmf-p-allf");
    const setTakeover = on => {
      form.classList.toggle("cmf-takeover", on);
      tabs?.classList.toggle("cmf-hide-tabs", on);
      allBtn.textContent = on ? "All filters ▾" : "Hide extra filters ▴";
    };
    setTakeover(true);
    allBtn.onclick = () => setTakeover(!form.classList.contains("cmf-takeover"));

    // ----- Sort dropdown (Cardmarket's own sort, so it covers every page) -----
    const sortSel = findSelectBy(form, /sort/i);
    if (sortSel && !sortSel.multiple) {
      const mine = bar.querySelector(".cmf-p-sort");
      [...sortSel.options].forEach(o => { const c = document.createElement("option"); c.value = o.value; c.textContent = clean(o.text); mine.appendChild(c); });
      mine.value = sortSel.value;
      bar.querySelector(".cmf-p-sortrow").hidden = false;
      mine.onchange = () => { sortSel.value = mine.value; fire(sortSel); submit(form); };
    }
    // Also covers searches started with Cardmarket's own Filter button
    form.addEventListener("submit", () => forceNo(form), true);

    const $ = s => bar.querySelector(s);
    const list = $(".cmf-p-list"), status = $(".cmf-p-status");

    function render(selectName) {
      list.innerHTML = "";
      const ph = document.createElement("option");
      ph.value = ""; ph.textContent = "— choose preset —";
      list.appendChild(ph);
      presets.forEach((p, i) => {
        const o = document.createElement("option");
        o.value = i;
        o.textContent = (p.auto ? "★ " : "") + p.name;
        list.appendChild(o);
      });
      const want = selectName || activePresetName();
      const i = want ? presets.findIndex(p => p.name === want) : -1;
      list.value = i > -1 ? String(i) : "";
      $(".cmf-p-apply").disabled = !presets.length;
    }
    render();
    const current = () => (list.value === "" ? null : presets[+list.value]);

    // Quick toggles: each tap moves to the next option (Any → Yes → No …) and re-filters
    const quick = $(".cmf-p-quick");
    for (const q of QUICK) {
      const sel = findSelectBy(form, q.re);
      if (!sel || sel.multiple || sel.options.length < 2) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cmf-p-chip";
      const opt = sel.options[sel.selectedIndex] || sel.options[0];
      btn.textContent = `${q.label}: ${clean(opt.text)}`;
      btn.classList.toggle("cmf-p-on", sel.selectedIndex > 0);
      btn.onclick = () => {
        sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length;
        fire(sel);
        btn.textContent = `${q.label}: ${clean(sel.options[sel.selectedIndex].text)}…`;
        submit(form);
      };
      quick.appendChild(btn);
    }
    const gridBtn = document.createElement("button");
    gridBtn.type = "button";
    gridBtn.className = "cmf-p-chip cmf-g-chip";
    const paintGrid = on => { gridBtn.textContent = `Grid: ${on ? "On" : "Off"}`; gridBtn.classList.toggle("cmf-p-on", on); };
    browser.storage.local.get({ grid: false }).then(s => paintGrid(s.grid));
    gridBtn.onclick = async () => {
      const { grid } = await browser.storage.local.get({ grid: false });
      paintGrid(!grid);
      browser.storage.local.set({ grid: !grid });
    };
    if (!cmfIsProductPage()) quick.appendChild(gridBtn);

    // Language: English ⇄ Any (uses Cardmarket's own filter, so it covers every page)
    const langSel = findSelectBy(form, /language/i);
    if (langSel) {
      const en = [...langSel.options].find(o => /^\s*english/i.test(o.text));
      if (en) {
        const isEnglish = () => {
          const chosen = [...langSel.options].filter(o => o.selected && o.value);
          return chosen.length === 1 && chosen[0] === en;
        };
        const langBtn = document.createElement("button");
        langBtn.type = "button";
        langBtn.className = "cmf-p-chip";
        const paint = () => { const on = isEnglish(); langBtn.textContent = `Language: ${on ? "English" : "Any"}`; langBtn.classList.toggle("cmf-p-on", on); };
        paint();
        langBtn.onclick = () => {
          const toEnglish = !isEnglish();
          if (langSel.multiple) {
            [...langSel.options].forEach(o => (o.selected = toEnglish ? o === en : !o.value));
          } else {
            const anyOpt = [...langSel.options].find(o => !o.value) || langSel.options[0];
            langSel.value = toEnglish ? en.value : anyOpt.value;
          }
          fire(langSel);
          langBtn.textContent = `Language: ${toEnglish ? "English" : "Any"}…`;
          submit(form);
        };
        quick.appendChild(langBtn);
      }
    }

    // Rarity: pick one or more from Cardmarket's own rarity list
    const rarSel = findSelectBy(form, /rarity/i);
    if (rarSel) {
      const opts = [...rarSel.options].filter(o => o.value && !/^\s*all\s*$/i.test(o.text));
      const rarBtn = document.createElement("button");
      rarBtn.type = "button";
      rarBtn.className = "cmf-p-chip";
      const chosen = () => opts.filter(o => o.selected);
      const paint = () => {
        const c = chosen();
        rarBtn.textContent = "Rarity: " + (c.length ? (c.length > 2 ? `${clean(c[0].text)} +${c.length - 1}` : c.map(o => clean(o.text)).join(", ")) : "Any") + " ▾";
        rarBtn.classList.toggle("cmf-p-on", c.length > 0);
      };
      paint();
      rarBtn.onclick = e => {
        e.stopPropagation();
        document.getElementById("cmf-rpop")?.remove();
        const pop = document.createElement("div");
        pop.id = "cmf-rpop";
        const picked = new Set(chosen().map(o => o.value));
        const rows = opts.map(o => {
          const b = document.createElement("button");
          b.type = "button";
          const draw = () => { b.textContent = (picked.has(o.value) ? "☑ " : "☐ ") + clean(o.text); };
          draw();
          b.onclick = ev => { ev.stopPropagation(); picked.has(o.value) ? picked.delete(o.value) : picked.add(o.value); draw(); };
          return b;
        });
        const actions = document.createElement("div");
        actions.className = "cmf-rpop-actions";
        const anyB = document.createElement("button"); anyB.type = "button"; anyB.textContent = "Any";
        const goB = document.createElement("button"); goB.type = "button"; goB.textContent = "Apply"; goB.className = "cmf-rpop-go";
        const run = () => {
          if (rarSel.multiple) {
            [...rarSel.options].forEach(o => (o.selected = picked.size ? picked.has(o.value) : !o.value));
          } else {
            const first = [...picked][0];
            rarSel.value = first || ([...rarSel.options].find(o => !o.value) || rarSel.options[0]).value;
          }
          fire(rarSel);
          pop.remove(); paint(); submit(form);
        };
        anyB.onclick = ev => { ev.stopPropagation(); picked.clear(); run(); };
        goB.onclick = ev => { ev.stopPropagation(); run(); };
        actions.append(anyB, goB);
        pop.append(...rows, actions);
        document.body.appendChild(pop);
        const r = rarBtn.getBoundingClientRect();
        pop.style.left = Math.max(8, Math.min(r.left + scrollX, scrollX + innerWidth - pop.offsetWidth - 8)) + "px";
        pop.style.top = (r.bottom + scrollY + 4) + "px";
        const off = ev => { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener("click", off, true); } };
        setTimeout(() => document.addEventListener("click", off, true), 0);
      };
      quick.appendChild(rarBtn);
    }

    $(".cmf-p-apply").onclick = () => current() && applyPreset(form, current(), status);
    $(".cmf-p-more").onclick = () => { $(".cmf-p-manage").hidden = !$(".cmf-p-manage").hidden; };

    $(".cmf-p-save").onclick = async () => {
      const name = $(".cmf-p-name").value.trim();
      if (!name) { say(status, "Give the preset a name first.", true); return; }
      const exp = $(".cmf-p-exp").value.trim();
      const expSel = findExpansionSelect(form);
      const preset = {
        name,
        fields: snapshot(form, exp ? expSel : null), // the rule replaces the saved expansion choice
        expansionContains: exp,
        auto: false
      };
      const i = presets.findIndex(p => p.name === name);
      if (i > -1) { preset.auto = presets[i].auto; presets[i] = preset; } else presets.push(preset);
      await savePresets(presets);
      render(name);
      $(".cmf-p-name").value = ""; $(".cmf-p-exp").value = "";
      say(status, `Saved "${name}".`);
    };

    $(".cmf-p-auto").onclick = async () => {
      const p = current(); if (!p) return;
      const turnOn = !p.auto;
      presets.forEach(x => (x.auto = false));
      p.auto = turnOn;
      await savePresets(presets);
      render(p.name);
      say(status, turnOn ? `"${p.name}" is now the default.` : "No default preset.");
    };

    $(".cmf-p-del").onclick = async () => {
      const p = current(); if (!p) return;
      presets.splice(+list.value, 1);
      await savePresets(presets);
      render();
      say(status, `Deleted "${p.name}".`);
    };

    $(".cmf-p-diag").onclick = async () => {
      const info = {
        url: location.pathname, method: form.method, action: form.getAttribute("action"),
        fields: namedFields(form).map(e => ({
          tag: e.tagName, type: e.type, name: e.name, id: e.id, multiple: e.multiple,
          options: e.options ? [...e.options].slice(0, 5).map(o => `${o.value}=${o.text}`) : undefined
        })),
        sampleRow: (document.querySelector(".article-row, [id^='articleRow'], .table-body > .row")?.outerHTML || "none found").slice(0, 4000)
      };
      try { await navigator.clipboard.writeText(JSON.stringify(info, null, 1)); say(status, "Form info copied — paste it to Claude."); }
      catch { console.log("[cmf] form info", info); say(status, "Couldn't copy; info is in the browser console.", true); }
    };

    // Auto-apply the default preset on an unfiltered page (once per visit)
    const def = presets.find(p => p.auto);
    const key = "cmf-applied:" + location.pathname;
    if (!autoTried && def && !location.search && !sessionStorage.getItem(key)) {
      autoTried = true;
      say(status, `Applying default "${def.name}"…`);
      applyPreset(form, def, status);
    }
  }

  // The form can render late, so keep looking for it
  // Outside Singles pages: just a small bar with the Grid toggle
  function buildListToggle() {
    const res = cmfFindResults();
    if (!res) return;
    const u = new URL(location.href);
    const gallery = /gallery/i.test(u.searchParams.get("mode") || "") || res.container.classList.contains("cmf-gal");
    const bar = document.createElement("div");
    bar.id = "cmf-mini";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cmf-p-chip" + (gallery ? " cmf-p-on" : "");
    btn.textContent = `Grid: ${gallery ? "On" : "Off"}`;
    btn.onclick = () => {
      u.searchParams.set("mode", gallery ? "list" : "gallery");
      u.searchParams.delete("site");
      browser.storage.local.set({ grid: !gallery });
      location.href = u.toString();
    };
    bar.appendChild(btn);
    if (isBoosterList()) {
      const ns = document.createElement("button");
      ns.type = "button";
      ns.className = "cmf-p-chip cmf-ns-chip";
      ns.onclick = () => browser.storage.local.set({ hideNonStandard: !nsSettings.hideNonStandard });
      bar.appendChild(ns);
    }
    const anchor = res.container.closest("table, .table, [class*='table']") || res.container;
    anchor.before(bar);
    applyNonStandard();
  }

  function buildMini() {
    if (document.getElementById("cmf-mini")) return;
    if (cmfIsProductPage()) return;   // no grid on single-product pages
    // Lists of products (e.g. /Products/Boosters): use Cardmarket's own gallery view
    if (cmfIsProductList()) { buildListToggle(); return; }
    const firstRow = document.querySelector(".article-row, [id^='articleRow']");
    if (!firstRow) return;
    const bar = document.createElement("div");
    bar.id = "cmf-mini";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cmf-p-chip";
    const paint = on => { btn.textContent = `Grid: ${on ? "On" : "Off"}`; btn.classList.toggle("cmf-p-on", on); };
    browser.storage.local.get({ grid: false }).then(s => paint(s.grid));
    btn.onclick = async () => {
      const { grid } = await browser.storage.local.get({ grid: false });
      paint(!grid);
      browser.storage.local.set({ grid: !grid });
    };
    bar.appendChild(btn);
    const table = firstRow.parentElement.closest("table, .table, [class*='table']") || firstRow.parentElement;
    table.before(bar);
  }

  function findFilterForms() {
    const forms = [...document.forms].filter(f => findExpansionSelect(f));
    if (forms.length) return forms;
    const f = findFilterForm();
    return f ? [f] : [];
  }

  // Phones: replace Cardmarket's floating Filter/Wants pill with one button that
  // opens the filter pop-up (where our bar is built)
  function setupFab() {
    if (document.getElementById("cmf-fab")) return;
    const pill = document.querySelector(".filter-toggle-pill");
    if (!pill) return;
    pill.classList.add("cmf-hide-pill");
    const fab = document.createElement("button");
    fab.type = "button";
    fab.id = "cmf-fab";
    fab.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M3 5h18l-7 8.5V19l-4 2v-7.5z"/></svg><span>Filters</span>';
    fab.onclick = () => pill.click();   // runs Cardmarket's own "open filters" pop-up
    document.body.appendChild(fab);
  }

  // Cardmarket's gallery view shows one huge card per row on phones: lay its cards out
  // as our own grid instead (2 across on phones, more on wider screens)
  function applyGallery() {
    if (!cmfIsProductList()) return;
    const res = cmfFindResults();
    if (!res || res.kind === "offers") return;
    const withImg = res.rows.filter(r => r.querySelector("img")).length;
    const gallery = /gallery/i.test(new URL(location.href).searchParams.get("mode") || "") || withImg >= res.rows.length * 0.7;
    res.container.classList.toggle("cmf-gal", gallery);
  }

  // Booster lists: hide non-standard products by name (welcome / promo / sample …)
  const NS_DEFAULT = "welcome, promo, sample, box topper, buy-a-box, buy a box, relic token, demo, duels of the planeswalkers, secret lair, creature forge, prerelease, pre-release, pre release";
  // Words added to the defaults after release (merged into your list once per batch)
  const NS_BATCHES = {
    nsWordsV2: ["box topper", "buy-a-box", "buy a box", "relic token"],
    nsWordsV3: ["demo", "duels of the planeswalkers", "secret lair", "creature forge"],
    nsWordsV4: ["prerelease", "pre-release", "pre release"]
  };
  let nsSettings = { hideNonStandard: true, nonStandardWords: NS_DEFAULT };
  browser.storage.local.get({ ...nsSettings, nsWordsV2: false, nsWordsV3: false, nsWordsV4: false }).then(async s => {
    // Add newer default words once, keeping any words you added yourself
    for (const [flag, words] of Object.entries(NS_BATCHES)) {
      if (s[flag]) continue;
      const have = (s.nonStandardWords || "").split(",").map(w => w.trim()).filter(Boolean);
      words.forEach(w => { if (!have.some(h => h.toLowerCase() === w)) have.push(w); });
      s.nonStandardWords = have.join(", ");
      await browser.storage.local.set({ nonStandardWords: s.nonStandardWords, [flag]: true });
    }
    nsSettings = { hideNonStandard: s.hideNonStandard, nonStandardWords: s.nonStandardWords };
    applyNonStandard();
  });
  browser.storage.onChanged.addListener((c, area) => {
    if (area !== "local") return;
    if ("hideNonStandard" in c) nsSettings.hideNonStandard = c.hideNonStandard.newValue;
    if ("nonStandardWords" in c) nsSettings.nonStandardWords = c.nonStandardWords.newValue;
    if ("hideNonStandard" in c || "nonStandardWords" in c) applyNonStandard();
  });
  const isBoosterList = () => cmfIsProductList() && /\/Products\/Booster/i.test(location.pathname);
  function applyNonStandard() {
    if (!isBoosterList()) return;
    const res = cmfFindResults();
    if (!res) return;
    const words = (nsSettings.nonStandardWords || "").split(",").map(w => w.trim().toLowerCase()).filter(Boolean);
    let hidden = 0;
    for (const r of res.rows) {
      const name = (r.querySelector("a[href*='/Products/']")?.textContent || r.textContent).toLowerCase();
      const hide = nsSettings.hideNonStandard && words.some(w => name.includes(w));
      r.classList.toggle("cmf-hide-ns", hide);
      if (hide) hidden++;
    }
    const chip = document.querySelector("#cmf-mini .cmf-ns-chip");
    if (chip) {
      chip.textContent = nsSettings.hideNonStandard ? `Non-standard: Hidden${hidden ? ` (${hidden})` : ""}` : "Non-standard: Shown";
      chip.classList.toggle("cmf-p-on", !!nsSettings.hideNonStandard);
      chip.title = `Hides products whose name contains: ${words.join(", ")} (edit the words in the toolbar popup)`;
    }
  }

  function tryBuild() {
    applyGallery();
    applyNonStandard();
    if (!/\/Singles\b/i.test(location.pathname)) { buildMini(); return; }   // Presets bar is for Singles pages only
    findFilterForms().forEach(build);
    setupFab();
  }
  tryBuild();
  let pendingBuild = null;
  new MutationObserver(() => {
    if (pendingBuild) return;
    pendingBuild = setTimeout(() => { pendingBuild = null; tryBuild(); }, 80);
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
