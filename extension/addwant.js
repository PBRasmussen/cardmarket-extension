// Cardmarket Listing Filter — quick "add to want list"
// Uses Cardmarket's own "Add to Wants" form from the card's page, so it
// behaves exactly like adding it by hand (including the security token).
// Loaded before content.js, which calls cmfWantButton().

const cmfFormCache = new Map(); // product URL -> { action, method, fields, listName, lists }

async function cmfFindWantForm(productUrl) {
  if (cmfFormCache.has(productUrl)) return cmfFormCache.get(productUrl);
  const res = await fetch(productUrl, { credentials: "include" });
  if (!res.ok) throw new Error(`card page returned HTTP ${res.status}`);
  const doc = new DOMParser().parseFromString(await res.text(), "text/html");

  const forms = [...doc.forms];
  const form =
    forms.find(f => [...f.elements].some(e => /wants?_?list|idwants/i.test(e.name))) ||
    forms.find(f => /wants/i.test(f.getAttribute("action") || "")) ||
    forms.find(f => /add to wants|wants list/i.test(f.textContent));
  if (!form) throw new Error("couldn't find Cardmarket's Add to Wants form (are you logged in?)");

  const listSel = [...form.querySelectorAll("select")].find(s => /wants|list/i.test(s.name)) || null;
  // Language is always set to English
  const isLang = e => /lang/i.test(e.name + " " + e.id);
  const labelOf = e => {
    const l = (e.id && doc.querySelector(`label[for="${CSS.escape(e.id)}"]`)) || e.closest("label");
    return ((l ? l.textContent : "") + " " + (e.getAttribute("aria-label") || "") + " " + (e.getAttribute("title") || "")).trim();
  };
  const fields = [];
  let langSet = false, foil = null;
  for (const e of form.elements) {
    if (!e.name || e === listSel || ["submit", "button", "reset", "file"].includes(e.type)) continue;
    // Foil is decided at submit time from the page's Foil quick filter
    if (/foil/i.test(e.name + " " + e.id)) {
      if (e.tagName === "SELECT") foil = { name: e.name, kind: "select", options: [...e.options].map(o => ({ value: o.value, text: o.text.trim() })) };
      else if (e.type === "checkbox") foil = { name: e.name, kind: "checkbox", value: e.value || "on" };
      else if (e.type === "radio") { (foil ||= { name: e.name, kind: "radio", options: [] }).options.push({ value: e.value, text: labelOf(e) || e.value }); }
      continue;
    }
    if (isLang(e)) {
      if (e.tagName === "SELECT") {
        const en = [...e.options].find(o => /^\s*english\s*$/i.test(o.text));
        if (en) { fields.push([e.name, en.value]); langSet = true; continue; }
      } else if (e.type === "checkbox" || e.type === "radio") {
        if (/english/i.test(labelOf(e))) { fields.push([e.name, e.value]); langSet = true; }
        continue;
      }
    }
    if ((e.type === "checkbox" || e.type === "radio") && !e.checked) continue;
    if (e.tagName === "SELECT" && e.multiple) { [...e.selectedOptions].forEach(o => fields.push([e.name, o.value])); continue; }
    fields.push([e.name, e.value]);
  }
  const submitBtn = form.querySelector("button[name], input[type=submit][name]");
  if (submitBtn) fields.push([submitBtn.name, submitBtn.value]);

  const info = {
    action: new URL(form.getAttribute("action") || productUrl, productUrl).toString(),
    method: (form.getAttribute("method") || "post").toUpperCase(),
    fields,
    langSet,
    foil,
    listName: listSel ? listSel.name : null,
    lists: listSel ? [...listSel.options].filter(o => o.value).map(o => ({ id: o.value, name: o.text.trim() })) : []
  };
  cmfFormCache.set(productUrl, info);
  return info;
}

// Current state of the Foil quick filter on this page: "yes" | "no" | "any"
function cmfPageFoil() {
  const sels = [...document.querySelectorAll("select")].filter(s => !s.closest("#cmf-presets"));
  const sel = sels.find(s => /foil/i.test(s.name + " " + s.id)) ||
    sels.find(s => { let p = s.parentElement; for (let i = 0; i < 3 && p; i++, p = p.parentElement) { const t = p.textContent.replace(s.textContent, ""); if (t.length < 60 && /foil/i.test(t)) return true; } return false; });
  const t = sel ? (sel.selectedOptions[0]?.text || "").replace(/\s*\(.*\)\s*$/, "").trim().toLowerCase() : "";
  if (/^(yes|foil)$/.test(t)) return "yes";
  if (/^(no|non-?foil)$/.test(t)) return "no";
  return "any";
}

function cmfFoilValue(foil, state) {
  if (foil.kind === "checkbox") return state === "yes" ? foil.value : null;
  const re = state === "yes" ? /^(yes|foil)\b/i : state === "no" ? /^(no|non-?foil)\b/i : /^(any|all|-|)$/i;
  const o = foil.options.find(o => re.test(o.text)) || (state === "any" ? foil.options.find(o => o.value === "") : null);
  return o ? o.value : null;
}

async function cmfSubmitWant(info, listId) {
  const body = new URLSearchParams(info.fields);
  if (info.foil) {
    const v = cmfFoilValue(info.foil, cmfPageFoil());
    if (v != null) body.set(info.foil.name, v);
  }
  if (info.listName && listId) body.set(info.listName, listId);
  const opts = { method: info.method, credentials: "include" };
  let url = info.action;
  if (info.method === "GET") { const u = new URL(url); u.search = body.toString(); url = u.toString(); }
  else { opts.body = body; opts.headers = { "Content-Type": "application/x-www-form-urlencoded" }; }
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const doc = new DOMParser().parseFromString(await res.text(), "text/html");
  const err = doc.querySelector(".alert-danger, .alert-error");
  if (err && err.textContent.trim()) throw new Error(err.textContent.trim().slice(0, 120));
  cmfFormCache.delete(info.productUrl); // token may be single-use
}

function cmfClosePop() { document.getElementById("cmf-wpop")?.remove(); }

function cmfShowPicker(anchor, lists, onPick) {
  cmfClosePop();
  const pop = document.createElement("div");
  pop.id = "cmf-wpop";
  const title = document.createElement("div");
  title.className = "cmf-wpop-title";
  title.textContent = "Add to which want list?";
  pop.appendChild(title);
  for (const l of lists) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = l.name;
    b.onclick = () => { cmfClosePop(); onPick(l); };
    pop.appendChild(b);
  }
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "cmf-wpop-cancel";
  cancel.textContent = "Cancel";
  cancel.onclick = cmfClosePop;
  pop.appendChild(cancel);
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  const left = Math.min(Math.max(8, r.left + scrollX), scrollX + innerWidth - pop.offsetWidth - 8);
  pop.style.left = left + "px";
  pop.style.top = (r.bottom + scrollY + 4) + "px";
  setTimeout(() => document.addEventListener("click", function off(e) {
    if (!pop.contains(e.target)) { cmfClosePop(); document.removeEventListener("click", off, true); }
  }, true), 0);
}

// Returns a "♡ Want" button for a product link; cardName is the normalised name
function cmfWantButton(productUrl, cardName, extraClass) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "cmf-want-btn " + (extraClass || "");
  browser.storage.local.get("activeWantList").then(({ activeWantList }) => {
    btn.title = activeWantList ? `Add to "${activeWantList.name}"` : "Choose an Active want list in the filter bar";
  });
  btn.textContent = "♡ Want";
  const flash = (t, ms = 2000) => { btn.textContent = t; setTimeout(() => (btn.textContent = "♡ Want"), ms); };

  btn.onclick = async e => {
    e.preventDefault(); e.stopPropagation();
    btn.disabled = true; btn.textContent = "…";
    try {
      const info = await cmfFindWantForm(productUrl);
      info.productUrl = productUrl;
      const go = async list => {
        btn.disabled = true; btn.textContent = "Adding…";
        try {
          await cmfSubmitWant(info, list && list.id);
          await browser.storage.local.set({ lastWantList: list ? list.id : null });
          // The list isn't empty any more: Wants only and ♥? skip lists they think are empty
          if (list) {
            const { wants } = await browser.storage.local.get("wants");
            const saved = wants?.listsInfo?.find(l => l.id === list.id);
            if (saved) { saved.count = (saved.count || 0) + 1; await browser.storage.local.set({ wants }); }
          }
          flash(list ? `♥ Added to ${list.name}` : "♥ Added", 2500);
          // Update the saved wants after the confirmation has been seen
          // (this also hides ♡ Want on every offer of this printing)
          setTimeout(async () => {
            const { wants } = await browser.storage.local.get("wants");
            const entry = cmfWantEntry(cardName, productUrl);
            if (wants && cardName && !cmfIsWanted(cmfWantIndex(wants), entry.n, entry.p)) {
              if (!wants.names.includes(cardName)) wants.names.push(cardName);
              wants.entries?.push(entry);
              await browser.storage.local.set({ wants });
            }
          }, 2500);
        } catch (err) {
          flash("Failed", 2500);
          alertLike(btn, `Couldn't add: ${err.message}`, productUrl);
        } finally { btn.disabled = false; }
      };
      const { activeWantList } = await browser.storage.local.get("activeWantList");
      let list = null;
      if (info.lists.length) {
        if (activeWantList) {
          list = info.lists.find(l => l.id === activeWantList.id) ||
                 info.lists.find(l => l.name.toLowerCase() === activeWantList.name.toLowerCase());
        }
        if (!list && info.lists.length === 1) list = info.lists[0];
        if (!list) {
          btn.disabled = false; flash("Choose a list", 2500);
          alertLike(btn, activeWantList ? `"${activeWantList.name}" wasn't offered for this card.` : "Choose an Active want list in the filter bar first.", productUrl);
          return;
        }
      }
      await go(list);
    } catch (err) {
      btn.disabled = false; flash("Failed", 2500);
      alertLike(btn, `Couldn't add: ${err.message}`, productUrl);
    }
  };
  return btn;
}

// Small inline error with a link to do it by hand on the card page
function alertLike(anchor, msg, productUrl) {
  cmfClosePop();
  const pop = document.createElement("div");
  pop.id = "cmf-wpop";
  pop.className = "cmf-wpop-err";
  pop.textContent = msg + " ";
  const a = document.createElement("a");
  a.href = productUrl; a.target = "_blank"; a.textContent = "Open card page";
  pop.appendChild(a);
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.left = Math.max(8, Math.min(r.left + scrollX, scrollX + innerWidth - pop.offsetWidth - 8)) + "px";
  pop.style.top = (r.bottom + scrollY + 4) + "px";
  setTimeout(cmfClosePop, 6000);
}
