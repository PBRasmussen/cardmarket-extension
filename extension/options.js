// The extension's options page (Firefox add-ons settings → Options / Preferences)
const DEFAULTS = { showCsv: false, showPageInfo: false };
browser.storage.local.get(DEFAULTS).then(s => {
  for (const id of Object.keys(DEFAULTS)) {
    const box = document.getElementById(id);
    box.checked = s[id];
    box.addEventListener("change", () => browser.storage.local.set({ [id]: box.checked }));
  }
});

// ---------- backup and restore ----------
// Everything you've set, but not what the extension can read again by itself (the
// want lists' contents and other sellers' prices). Only these are ever restored:
const KINDS = {
  presets: "array", activeWantList: "object", lastWantList: "string",
  enabled: "boolean", language: "string", country: "string", maxPrice: "any", minQty: "any", mode: "string",
  wantsOnly: "boolean", grid: "boolean", endless: "boolean", hideUnbuyable: "boolean",
  hideNonStandard: "boolean", nonStandardWords: "string",
  boosterQty: "number", boosterSort: "string", boosterUK: "boolean", sealedQty: "number",
  wantTargets: "object", sealedTargets: "object", sealedWeights: "object",
  showCsv: "boolean", showPageInfo: "boolean",
  // one-off changes already made to the settings above, so they aren't made twice
  seededEverything: "boolean", seededNoTokens: "boolean", cmfFilterReset: "boolean",
  nsWordsV2: "boolean", nsWordsV3: "boolean", nsWordsV4: "boolean"
};
const MERGED = ["wantTargets", "sealedTargets", "sealedWeights"];   // added to what's here, not replaced
const kindOf = v => (Array.isArray(v) ? "array" : v === null ? "null" : typeof v);
const isPoint = p => Array.isArray(p) && /^\d{4}-\d\d-\d\d$/.test(p[0]) && p.length === 4 && p.slice(1).every(Number.isFinite);
function usable(k, v) {
  if (k.startsWith("hist:")) return Array.isArray(v) && v.every(isPoint);
  if (!Object.hasOwn(KINDS, k)) return false;
  if (KINDS[k] === "any") return ["string", "number"].includes(kindOf(v));
  if (MERGED.includes(k)) return kindOf(v) === "object" && Object.values(v).every(Number.isFinite);
  if (k === "presets") return Array.isArray(v) && v.every(p => kindOf(p) === "object");
  return kindOf(v) === KINDS[k];
}

const $ = id => document.getElementById(id);
const say = (text, bad) => { $("backupMsg").textContent = text; $("backupMsg").classList.toggle("bad", !!bad); };

async function makeBackup() {
  const all = await browser.storage.local.get(null);
  const settings = Object.fromEntries(Object.entries(all).filter(([k, v]) => usable(k, v)));
  return JSON.stringify({ app: "cardmarket-filter", format: 1, made: new Date().toISOString(), settings });
}
$("save").onclick = async () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([await makeBackup()], { type: "application/json" }));
  a.download = `cardmarket-filter-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  say("Backup saved to your downloads.");
};
$("copy").onclick = async () => {
  const text = await makeBackup();
  try { await navigator.clipboard.writeText(text); say("Backup copied. Paste it into the box on your other device."); }
  catch { $("paste").value = text; $("paste").select(); say("Couldn't copy it for you: copy the text in the box below."); }
};

async function restore(text) {
  let data;
  try { data = JSON.parse(text); } catch { say("That isn't a complete backup. Nothing was changed.", true); return; }
  if (data?.app !== "cardmarket-filter" || data.format !== 1 || kindOf(data.settings) !== "object") {
    say("That isn't a backup from this extension. Nothing was changed.", true); return;
  }
  const good = Object.entries(data.settings).filter(([k, v]) => usable(k, v));
  if (!good.length) { say("There are no settings in that backup. Nothing was changed.", true); return; }
  const when = new Date(data.made);
  if (!confirm(`Restore the backup${isNaN(when) ? "" : ` from ${when.toLocaleString("en-GB")}`}? Your presets and settings on this device will be replaced. Targets, weights and price history are added to what's here.`)) return;
  const now = await browser.storage.local.get(null);
  const out = {};
  for (const [k, v] of good) {
    if (MERGED.includes(k)) out[k] = { ...now[k], ...v };
    else if (k.startsWith("hist:")) {
      const points = new Map([...(now[k] || []), ...v].map(p => [`${p[0]}|${p[3]}`, p]));
      out[k] = [...points.values()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).slice(-200);
    } else out[k] = v;
  }
  await browser.storage.local.set(out);
  for (const id of Object.keys(DEFAULTS)) if (id in out) $(id).checked = out[id];
  $("paste").value = "";
  say("Restored. Reload any open Cardmarket pages.");
}
$("file").onchange = async () => { const f = $("file").files[0]; if (f) await restore(await f.text()); $("file").value = ""; };
$("restore").onclick = () => restore($("paste").value.trim());
