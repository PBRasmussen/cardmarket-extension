// Cardmarket Listing Filter — reading want lists, and matching cards to wants by printing
// A want is either one exact printing (its link goes to /Products/Singles/<set>/<card>) or a
// card in any of the chosen sets, or any set at all (its link goes to /Cards/<card>).
// Shared by content.js, wants.js, addwant.js and wantprices.js.

const CMF_CONDS = ["mint", "near mint", "excellent", "good", "light played", "played", "poor"];

const cmfLabelsOf = el => [...el.querySelectorAll("[aria-label],[data-bs-original-title],[data-bs-title],[title]")]
  .map(e => (e.getAttribute("aria-label") || e.getAttribute("data-bs-original-title") || e.getAttribute("data-bs-title") || e.getAttribute("title") || "").trim());
const cmfCardName = t => (t || "")
  .replace(/\s*\((v\.\s*\d+|version\s*\d+)\)/ig, "")
  .replace(/\s+/g, " ").trim().toLowerCase();

// "/en/Magic/Products/Singles/Bloomburrow/Sol-Ring-V1?isFoil=Y" → "bloomburrow/sol-ring-v1" ("" if not one printing)
function cmfPrinting(href) {
  const m = (href || "").match(/\/Products\/Singles\/([^/?#]+\/[^/?#]+)/i);
  if (!m) return "";
  try { return decodeURIComponent(m[1]).toLowerCase(); } catch { return m[1].toLowerCase(); }
}
// Set names compare the same whether from an icon label ("Commander: Star Trek") or an address ("Commander-Star-Trek")
const cmfSetKey = s => s.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");

// One want from a want list page (desktop table row or phone accordion item)
function cmfReadWant(el) {
  const link = el.querySelector("a[href*='/Cards/'], a[href*='/Products/Singles/']");
  if (!link) return null;
  const ABBR = { MT: 0, NM: 1, EX: 2, GD: 3, LP: 4, PL: 5, PO: 6 };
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
    foilText = fd ? (fd.textContent + " " + cmfLabelsOf(fd).join(" ")) : "";
  }
  const sets = setBox ? cmfLabelsOf(setBox).filter(Boolean) : [];
  // Page text runs together ("≥EXExcellent"): look for the full name first
  const ct = (condText || "").toLowerCase();
  const full = ["light played", "near mint", "excellent", "played", "mint", "good", "poor"].find(n => ct.includes(n));
  const cm = (condText || "").match(/(MT|NM|EX|GD|LP|PL|PO)/);
  const minCond = full ? CMF_CONDS.indexOf(full) : cm ? ABBR[cm[1]] : 6;
  const foil = /\bY\b|yes/i.test(foilText.trim()) ? "Y" : /^\s*N\s*$|no/i.test(foilText.trim()) ? "N" : "Any";
  return { el, link, name: link.textContent.trim(), amount, sets, minCond, foil };
}
function cmfReadWants(doc) {
  const rows = [...doc.querySelectorAll("table.data-table tbody tr")];
  const items = [...doc.querySelectorAll(".accordion-item")].filter(i => i.querySelector(".wants-descriptionList"));
  return [...rows, ...items].map(cmfReadWant).filter(Boolean);
}

// What gets saved for matching: { n: card name, p: printing or "", s: [set keys] (empty = any set) }
function cmfWantEntry(name, href, sets = []) {
  const p = cmfPrinting(href);
  return { n: cmfCardName(name), p, s: p ? [] : sets.map(cmfSetKey) };
}
function cmfWantIndex(wants) {
  const ix = { printings: new Set(), cards: new Map(), names: null, size: 0 };
  if (wants?.entries) {
    for (const { n, p, s } of wants.entries) {
      if (p) { ix.printings.add(p); continue; }
      const sets = ix.cards.get(n) || { any: false, keys: new Set() };
      if (s.length) s.forEach(k => sets.keys.add(k)); else sets.any = true;
      ix.cards.set(n, sets);
    }
    ix.size = ix.printings.size + ix.cards.size;
  } else {   // saved by an older version: only names known until the lists are next read
    ix.names = new Set(wants?.names || []);
    ix.size = ix.names.size;
  }
  return ix;
}
function cmfIsWanted(ix, name, printing) {
  if (ix.names) return !!name && ix.names.has(name);
  if (printing && ix.printings.has(printing)) return true;
  const sets = ix.cards.get(name);
  return !!sets && (sets.any || (!!printing && sets.keys.has(cmfSetKey(printing.split("/")[0]))));
}
