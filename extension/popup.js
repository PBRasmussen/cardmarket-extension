const DEFAULTS = { endless: true, hideUnbuyable: true, enabled: false, language: "English", country: "United Kingdom", maxPrice: "", minQty: "", mode: "hide", showCsv: false, showPageInfo: false, nonStandardWords: "welcome, promo, sample, box topper, buy-a-box, buy a box, relic token, demo, duels of the planeswalkers, secret lair, creature forge, prerelease, pre-release, pre release" };
const ids = Object.keys(DEFAULTS);
const saved = document.getElementById("saved");
let t;

browser.storage.local.get(DEFAULTS).then(s => {
  for (const id of ids) {
    const el = document.getElementById(id);
    if (el.type === "checkbox") el.checked = s[id]; else el.value = s[id];
    el.addEventListener(el.type === "checkbox" || el.tagName === "SELECT" ? "change" : "input", save);
  }
});

function save() {
  const out = {};
  for (const id of ids) {
    const el = document.getElementById(id);
    out[id] = el.type === "checkbox" ? el.checked : el.value;
  }
  browser.storage.local.set(out).then(() => {
    saved.textContent = "Saved";
    clearTimeout(t);
    t = setTimeout(() => (saved.textContent = ""), 1200);
  });
}
