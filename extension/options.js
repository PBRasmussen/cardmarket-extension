// The extension's options page (Firefox add-ons settings → Options / Preferences)
const DEFAULTS = { showCsv: false, showPageInfo: false };
browser.storage.local.get(DEFAULTS).then(s => {
  for (const id of Object.keys(DEFAULTS)) {
    const box = document.getElementById(id);
    box.checked = s[id];
    box.addEventListener("change", () => browser.storage.local.set({ [id]: box.checked }));
  }
});
