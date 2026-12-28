// Cardmarket Listing Filter — "Cards in this pack" (booster and booster box pages)
// Links to the cards each booster can contain, slot by slot, on Scryfall. The data is the
// booster finder's (mtg-tools, built from MTGJSON): a small list says which boosters it
// knows, and the full one (about 1.4 MB) is only fetched when you open the panel.

(() => {
  const product = cmfSealedProduct();
  if (!product || !/booster/i.test(product.category)) return;
  const DATA = "https://pbrasmussen.github.io/mtg-tools/data/";
  // packs.json: slug → [set code, kind, approximate, layouts, sheets, query for every card, extra, slots]
  //   sheet: [name, cards per pack, foil, size, { rarity: share }, Scryfall query or queries, untraced cards]
  //   extra: 0 | { ln: cards from The List, list: their queries, all / few: set codes the every-card link over-includes }
  // scryfall-sets.json: slug → [set code, set name, has a booster-only search]

  // ---------- slot names, as in mtg-tools boosters/js/labels.js and config.js ----------
  const SHEET_CODE_NAMES = {
    frc: "Reality Fracture Commander",
    ecc: "Lorwyn Eclipsed Commander",
    tmc: "TMNT Eternal",
    fic: "Final Fantasy Commander",
    tle: "Avatar Eternal",
    otp: "Breaking News",
    mul: "Multiverse Legends",
    sta: "Mystical Archive",
    brr: "Retro Artifacts",
    sunf: "Sticker Sheet",
  };
  const BONUS_SHEETS = {
    spg: ["Special Guests", /guest/i],
    sta: ["Mystical Archive", /mystical/i],
    brr: ["Retro Artifacts", /retro artifact|schematic/i],
    mul: ["Multiverse Legends", /multiverse/i],
    tsb: ["Timeshifted", /timeshift/i],
    rex: ["Jurassic World", /jurassic/i],
    big: ["The Big Score", /big score/i],
    otp: ["Breaking News", /breaking/i],
    exp: ["Zendikar Expeditions", /expedition/i],
    mps: ["Kaladesh Inventions", /invention/i],
    mp2: ["Amonkhet Invocations", /invocation/i],
    wot: ["Enchanting Tales", /enchanting/i],
  };
  const SLOT_LABEL_OVERRIDES = {
    "tsp|tsts": "Timeshifted card",
    "tsr|special": "Timeshifted card",
    "ugin|altart": "Alternate-art card",
    "eld|ancillary": "Extra card (not in Draft Boosters)",
    "thb|ancillary": "Extra card (not in Draft Boosters)",
    "cns|draft": "Draft-matters card",
    "cns|draftFoil": "Foil draft-matters card",
    "plc|colorShiftedCommon": "Colour-shifted common",
    "plc|colorShiftedUncommonRare": "Colour-shifted uncommon or rare",
    "cmr|foilUncommonExtendedart": "Foil extended-art uncommon",
    "2xm|foilSecond": "Second foil Rare/mythic",
    "2xm|foilBorderlessSecond": "Second foil borderless card",
    "lci|emblemJurrasicWorld": "Jurassic World emblem",
    "aer|foilOrMasterpiece1In144": "Foil or Kaladesh Invention",
    "kld|foilOrMasterpiece1In144": "Foil or Kaladesh Invention",
    "akh|foilOrMasterpiece1In129": "Foil or Amonkhet Invocation",
    "hou|foilOrMasterpiece1In129": "Foil or Amonkhet Invocation",
    "bfz|foilOrMasterpiece1In144": "Foil or Zendikar Expedition",
    "ogw|foilOrMasterpiece1In144": "Foil or Zendikar Expedition",
    "kld|masterpiece": "Kaladesh Invention or Zendikar Expedition",
    "pip|hailCaesar": "Hail Caesar deck card",
    "pip|mutantMenace": "Mutant Menace deck card",
    "pip|science": "Science! deck card",
    "pip|scrappySurvivors": "Scrappy Survivors deck card",
    "pip|finale": "Finale (showcase Rare/mythic)",
    "who|blast": "Blast from the Past deck card",
    "who|timey": "Timey-Wimey deck card",
    "who|paradox": "Paradox Power deck card",
    "who|master": "Masters of Evil deck card",
    "who|tardis": "TARDIS card",
    "who|doctor": "Doctor card",
    "who|finale": "Finale (TARDIS card)",
    "cmr|special": "The Prismatic Piper",
    "clb|special": "Faceless One",
    "cmm|special": "Special (one card)",
    "rvr|manaSlot": "Mana slot (Signet or land)",
    "mb2|playtest": "Playtest card",
    "mb2|whiteBorder": "White-bordered reprint",
    "mom|showcaseWild": "Showcase Rare/mythic",
    "iko|foilShowcaseAny": "Foil showcase (any rarity)",
    "woe|altFrameFoil": "Foil alt-frame Rare/mythic (incl. Enchanting Tales)",
    "mh2|reprintToModern": "New-to-Modern reprint",
    "bro|doubleRainbowSerialized": "Serialized Retro Artifact",
  };
  const LABEL_RULES = [
    [/^A 30Retro Basic$/, "Retro-frame basic land"],
    [/^A 30Retro$/, "Retro-frame card"],
    [/^A 30Basic$/, "Basic land"],
    [/^A 30(\w+)$/, "$1"],
    [/^Dedicated Foil( Double Masters)?$/, "Foil (any rarity)"],
    [/^Nondraft /, ""],
    [/^Nonconspiracy /, ""],
    [/^Mid /, "Midnight Hunt "],
    [/^Vow /, "Crimson Vow "],
    [/Jurrasic/g, "Jurassic"],
    [/ \(1 in \d+\)/, ""],
    [/\bRare Mythic\b/g, "Rare/mythic"],
    [/\bCommon Uncommon\b/g, "Common/uncommon"],
    [/\bDfc\b/g, "Double-faced"],
    [/\bSfc\b/g, "Single-faced"],
    [/\bCu\b/g, "Common/uncommon"],
    [/\bRm\b/g, "Rare/mythic"],
    [/ With Showcase\b/g, " (incl. showcase)"],
    [/ With Boosterfun\b/g, " (incl. booster fun)"],
    [/^Basictype$/, "Basic-type land"],
    [/^Non Basictype Common$/, "Common"],
    [/^Basic$/, "Basic land"],
    [/\bNonlegendary\b/g, "Non-legendary"],
    [/^Common No Legend$/, "Common (not a legendary Turtle)"],
    [/^Uncommon Fable$/, "Uncommon (incl. Fable frame)"],
    [/^Rare\/mythic Boosterfun$/, "Rare/mythic (incl. booster fun)"],
    [/ Incl The Big Score$/, " (incl. The Big Score)"],
    [/\bBoosterfun\b/g, "Booster Fun"],
    [/\bExtendedart\b/g, "Extended-art"],
    [/\bNon Foil\b/g, "Non-foil"],
    [/\bFullart\b/g, "Full-art"],
    [/^The List$/, "The List"],
    [/1 In (\d+)/, ""],
    [/ And Mul$/, " (incl. Multiverse Legends)"],
    [/^Landmulticolorless$/, "Land, multicolour or colourless"],
    [/\bJp\b/g, "Japanese"],
    [/ Or /g, " or "],
    [/ And /g, " and "],
    [/\bRM\b/g, "Rare/mythic"],
    [/\bU\b/g, "Uncommon"],
    [/\bCU\b/g, "Common/uncommon"],
    [/^Basic Or Gainland$/, "Basic or gain land"],
    [/^Basic Or Common$/, "Basic or common"],
  ];

  const humanize = s => s.replace(/(\d+)In(\d+)/, " (1 in $2)").replace(/([a-z])([A-Z0-9])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/^./, c => c.toUpperCase());
  const basicLabel = name => LABEL_RULES.reduce((s, [from, to]) => s.replace(from, to), humanize(name)).replace(/\s+/g, " ").trim();
  const setsIn = query => [...new Set([...[query || []].flat().join(" ").toLowerCase().matchAll(/e:(\w+)/g)].map(m => m[1]))];

  function slotLabel(code, name, query) {
    code = code.toLowerCase();
    const fixed = SLOT_LABEL_OVERRIDES[`${code}|${name}`];
    if (fixed) return fixed;
    const sets = setsIn(query);
    // A set code inside the name, e.g. "nonFoilBoosterfunOrTmc": spell it out, or drop the booster's own
    const words = name.match(/[A-Z]?[a-z0-9]+/g) || [];
    const at = words.findIndex(w => (SHEET_CODE_NAMES[w.toLowerCase()] || w.toLowerCase() === code) && sets.includes(w.toLowerCase()));
    let label = basicLabel(name);
    if (at > -1) {
      const own = words[at].toLowerCase(), setName = SHEET_CODE_NAMES[own];
      const rest = words.filter((w, i) => i !== at && !(i === at - 1 && w === "And"))
        .map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w.toLowerCase())).join("");
      const text = rest && basicLabel(rest);
      if (own === code) label = text || label;
      else if (!text) label = setName;
      else if (text.toLowerCase().split(" ").includes(setName.split(" ")[0].toLowerCase())) label = text;
      else label = sets.some(s => s !== own) ? `${text} or ${setName}` : `${text} (${setName})`;
    }
    // Bonus sheets the slot also draws on
    const extra = sets.filter(s => s !== code && BONUS_SHEETS[s] && !BONUS_SHEETS[s][1].test(label)).map(s => BONUS_SHEETS[s][0]).join(", ");
    if (!extra) return label;
    if (sets.every(s => s !== code && BONUS_SHEETS[s])) return `${label} (${extra})`;
    return / \(incl\. .*\)$/.test(label) ? label.replace(/\)$/, `, ${extra})`) : `${label} (incl. ${extra})`;
  }

  // ---------- the panel ----------
  function link(query, text) {
    const a = cmfEl("a", null, text);
    a.href = `https://scryfall.com/search?q=${encodeURIComponent(query)}&unique=prints&order=set`;
    a.target = "_blank"; a.rel = "noopener noreferrer";
    return a;
  }
  // Long searches are split into parts
  const parts = (queries, one) => queries.flatMap((q, i) => [i ? " · " : "", link(q, queries.length > 1 ? `part ${i + 1}` : one)]);
  const RARITIES = ["mythic", "rare", "uncommon", "common", "special", "bonus"];
  const share = p => (p >= 0.01 ? Math.round(p * 100) : +(p * 100).toPrecision(1)) + "%";
  const perPack = n => (!n ? "very rare" : n >= 0.5 ? `×${Math.round(n * 10) / 10}` : `1 in ${Math.round(1 / n)}`);

  // Occasional sheets that belong together become one line: numbered versions of a theme
  // ("cats1", "cats2"…), or five or more starting with the same word ("pairAjani"…)
  function groupSheets(sheets) {
    const groups = new Map(), rare = s => s[1] < 0.5;
    const put = (key, kind, s) => {
      if (!groups.has(key)) groups.set(key, { kind, n: 0, sheets: [] });
      const g = groups.get(key);
      g.n += s[1]; g.sheets.push(s);
    };
    const first = s => s[0].match(/^[a-z]+/)?.[0] || s[0], base = s => s[0].replace(/\d+$/, "");
    const counted = by => sheets.filter(rare).reduce((m, s) => m.set(by(s), (m.get(by(s)) || 0) + 1), new Map());
    const versions = counted(base), families = counted(first);
    for (const s of sheets) {
      if (rare(s) && versions.get(base(s)) > 1) put(base(s), "versions", s);
      else if (rare(s) && families.get(first(s)) >= 5) put(`${first(s)}…`, "family", s);
      else put(s[0], "one", s);
    }
    return [...groups.values()];
  }
  const FAMILIES = { pair: "Card pair", third: "Third card (not matching the pair)" };

  // A slot's name, linked to its cards
  function slotName(code, [name, , foil, size, , query, untraced], label = slotLabel(code, name, query)) {
    const body = cmfEl("span");
    if (!query || untraced >= size) body.append(label);
    else if (Array.isArray(query)) body.append(`${label} (`, ...parts(query, "cards"), ")");
    else body.append(link(query, label));
    if (foil && !/foil/i.test(label)) body.append(" · foil");
    return body;
  }
  const cardsIn = ([, , , size, rarity]) => {
    const kinds = Object.entries(rarity || {}).sort((a, b) => RARITIES.indexOf(a[0]) - RARITIES.indexOf(b[0]));
    return `${size} card${size === 1 ? "" : "s"}${kinds.length > 1 ? ` · ${kinds.map(([k, p]) => `${share(p)} ${k}`).join(", ")}` : ""}`;
  };

  function line(code, { kind, n, sheets }) {
    const li = cmfEl("li"), name = sheets[0][0];
    let body;
    if (kind === "one") {
      body = slotName(code, sheets[0]);
      body.append(cmfEl("small", null, cardsIn(sheets[0])));
    } else if (kind === "versions") {
      body = cmfEl("span", null, `${slotLabel(code, name.replace(/\d+$/, ""), sheets[0][5])}: `);
      sheets.forEach((s, i) => body.append(i ? " · " : "", slotName(code, s, `version ${i + 1}`)));
      body.append(cmfEl("small", null, cardsIn(sheets[0])));
    } else {
      const word = name.match(/^[a-z]+/)[0], all = cmfEl("details");
      body = cmfEl("span", null, FAMILIES[word] || basicLabel(word));
      all.append(cmfEl("summary", null, `one of ${sheets.length}: show all`));
      [...sheets].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).forEach(s => {
        const row = cmfEl("div", null, `${perPack(s[1])} · `);
        row.append(slotName(code, s));
        all.appendChild(row);
      });
      body.append(all);
    }
    li.append(cmfEl("b", null, perPack(n)), body);
    return li;
  }

  function packPanel([code, , approximate, , sheets, everyCard, extra]) {
    const box = cmfEl("div");
    const list = extra ? extra.ln || 0 : 0;
    const every = cmfEl("div", "cmf-pack-all");
    if (everyCard) every.append(link(everyCard, `${list && !extra.list ? "Cards only in this booster" : `Every card it can contain${list ? " (except The List)" : ""}`} ↗`));
    if (list && extra.list) every.append(` · The List cards (${list}): `, ...parts(extra.list, "open"));
    box.appendChild(every);
    if (approximate) box.appendChild(cmfEl("div", "cmf-pack-note", "There's no data for this exact booster: this is a similar one from the same set, so treat it as approximate."));
    const ul = cmfEl("ul");
    groupSheets(sheets).sort((a, b) => b.n - a.n).forEach(g => ul.appendChild(line(code, g)));
    box.appendChild(ul);
    const wide = extra && (extra.all || extra.few) ? " The every-card link is approximate, because Scryfall limits how long a search can be; the ones on each line are more exact." : "";
    box.appendChild(cmfEl("div", "cmf-pack-note", `Average number per pack; tap a line for its cards on Scryfall.${wide} Source: MTGJSON.`));
    return box;
  }
  function setPanel([code, name, boosterOnly]) {
    const box = cmfEl("div");
    box.append(link(`e:${code}${boosterOnly ? " is:booster" : ""}`, `Cards from ${name} ↗`),
      cmfEl("div", "cmf-pack-note", "There's no list for this exact booster, so this shows the set's cards. Some may not come in it."));
    return box;
  }

  const getJson = async file => {
    const res = await fetch(`${DATA}${file}`, { credentials: "omit", referrerPolicy: "no-referrer" });
    if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
    return res.json();
  };
  // This page's entry; a box ("…-Play-Booster-Box") has the same packs as its booster
  function entry(data) {
    const want = [product.slug, product.slug.replace(/-(Box|Display)$/i, "")].map(s => s.toLowerCase());
    const key = want.map(w => Object.keys(data).find(k => k.toLowerCase() === w)).find(Boolean);
    return key && data[key];
  }

  let set = null, panel = null;
  function add() {
    const bar = document.getElementById("cmf-qtybar");
    if (!bar || bar.querySelector(".cmf-pack")) return;
    const box = cmfEl("div", "cmf-pack"), btn = cmfEl("button", "cmf-bchip"), body = cmfEl("div", "cmf-pack-body");
    btn.type = "button";
    body.hidden = true;
    const paint = () => { btn.textContent = `Cards in this pack ${body.hidden ? "▾" : "▴"}`; btn.setAttribute("aria-expanded", !body.hidden); };
    btn.onclick = async () => {
      body.hidden = !body.hidden;
      paint();
      if (body.hidden || body.dataset.ready) return;
      body.dataset.ready = "1";
      body.textContent = "Loading…";
      try {
        if (!panel) { const pack = entry(await getJson("packs.json")); panel = pack ? packPanel(pack) : setPanel(set); }
        body.replaceChildren(panel);
      } catch (e) {
        console.warn("[cmf] pack contents not loaded:", e.message);
        body.textContent = "Couldn't load the card list. Close this and try again.";
        delete body.dataset.ready;
      }
    };
    paint();
    box.append(btn, body);
    bar.appendChild(box);
  }

  getJson("scryfall-sets.json").then(sets => {
    set = entry(sets);
    if (!set) return;   // not a booster the finder knows
    add();
    let t = null;
    new MutationObserver(() => { clearTimeout(t); t = setTimeout(add, 200); }).observe(document.body, { childList: true, subtree: true });
  }).catch(e => console.warn("[cmf] pack contents not available:", e.message));
})();
