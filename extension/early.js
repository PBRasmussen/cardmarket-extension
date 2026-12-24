// Runs before the page draws: if any filter is on, keep offer rows hidden
// until content.js has checked them, so nothing flashes up and then vanishes.
// One-off: the old toolbar filter defaulted to on (UK sellers, English) and quietly
// hid most offers; switch it off once — it can be turned back on in the popup.
browser.storage.local.get({ cmfFilterReset: false }).then(s => {
  if (!s.cmfFilterReset) browser.storage.local.set({ enabled: false, cmfFilterReset: true });
});
browser.storage.local.get({ enabled: false, wantsOnly: false, grid: false, hideUnbuyable: true }).then(s => {
  if (s.enabled || s.wantsOnly || s.grid || s.hideUnbuyable) document.documentElement.classList.add("cmf-prehide");
});
// Safety net: never leave rows hidden if the main script didn't run
setTimeout(() => {
  if (!document.documentElement.dataset.cmfReady) document.documentElement.classList.remove("cmf-prehide");
}, 5000);
