// Cardmarket Listing Filter — sealed products: what's a sealed product page, roughly
// what it weighs, and what posting it to the UK costs.
// Shared by booster.js, boosterlist.js and boostersellers.js.

// "/en/Magic/Products/Booster-Boxes/<slug>" → { category, slug }, or null for singles, lists, search
function cmfSealedProduct(path = location.pathname) {
  const m = path.match(/\/Products\/(?!Singles\b|Search\b)([^/?#]+)\/([^/?#]+)/i);
  return m ? { category: m[1], slug: m[2] } : null;
}
const cmfIsBooster = category => /^Boosters$/i.test(category);
// Accessories have no language, so the English filter would hide every offer
const cmfHasLanguage = category =>
  !/sleeve|deck-?box|playmat|dice|album|binder|portfolio|storage|life-?counter|accessor|memorabilia|merch/i.test(category);

// Rough weight of one item in grams. ESTIMATES, packaging included: Cardmarket's
// help pages give no weights for sealed products. First match wins; you can correct a product's weight on its page.
const CMF_WEIGHTS = [
  [/\bcase\b/, 5500],
  [/art series/, 200],   // full set of about 81 art cards
  [/sleeve/, 100], [/deck-?\s?box/, 150], [/playmat/, 400], [/dice/, 60], [/album|binder|portfolio/, 800],
  [/commander.*(display|set of|bundle of)|(display|set of).*commander/, 2200],
  [/collector.*(box|display)/, 500],
  [/jumpstart.*(box|display)/, 1200],
  [/omega/, 60],
  [/booster[\s-]*(box|display)|(box|display) of/, 900],
  [/gift bundle|gift edition/, 1100],
  [/bundle|fat[\s-]*pack/, 900],
  [/scene box/, 600],
  [/secret lair/, 150],
  [/commander|brawl/, 500],
  [/prerelease|pre-release|tournament[\s-]*pack/, 300],
  [/starter kit|game night|two-player|duel deck|clash pack/, 500],
  [/deck|intro[\s-]*pack|planeswalker/, 300],
  [/tin\b/, 400],
  [/box|set/, 700]
];
function cmfUnitGrams(category, name) {
  // The product's own name says more than its category; the category is the fallback
  for (const text of [name, category]) {
    const t = (text || "").toLowerCase().replace(/[-_]+/g, " ");
    const hit = CMF_WEIGHTS.find(([re]) => re.test(t));
    if (hit) return hit[1];
  }
  return 500;
}
// Weight of an order. Loose boosters use steps that matched Cardmarket's basket
// (1 pack: 100 g, up to 5: 250 g, up to 10: 500 g), then 36 g each. That fits every
// basket seen: 11 packs went as up to 500 g, 20 as more; 25 as up to 1 kg, 30 as more.
function cmfOrderGrams(category, unitGrams, n) {
  if (!cmfIsBooster(category)) return unitGrams * n;
  return n === 1 ? 100 : n <= 5 ? 250 : n <= 10 ? 500 : Math.max(500, n * 36);
}
// The lightest and heaviest an order can be and still fit those baskets. Where both cost
// the same to post, the postage isn't an estimate.
function cmfGramsRange(category, unitGrams, n) {
  const g = cmfOrderGrams(category, unitGrams, n);
  if (!cmfIsBooster(category) || n <= 10) return [g, g];
  return [Math.min(n * 33.4, 1001 + (n - 30) * 31), n <= 25 ? 500 + (n - 11) * 35.7 : n * 40];
}

function cmfCountryName(id) {
  return Object.keys(CMF_SHIP.countries).find(n => String(CMF_SHIP.countries[n]) === String(id)) || "";
}

// Postage in GBP for n items at `price` (GBP, incl. any VAT) each, weighing `grams` in all,
// from a seller in that country: the cheapest method that takes the weight and value, or null.
// Where VAT is added on top, Cardmarket charges it on the shipping too (checked against a
// basket: VAT was 20% of articles + shipping), and picks the method by the value before VAT.
function cmfPostage(countryName, price, n, vat, grams) {
  const id = CMF_SHIP.countries[countryName];
  const valueEur = (price / vat * n) / CMF_SHIP.eurToGbp.euro;
  const method = (CMF_SHIP.methods[id] || []).find(([g, v]) => g >= grams && v >= valueEur);
  if (!method) return null;
  const rate = CMF_SHIP.eurToGbp[id === CMF_SHIP.UK ? "uk" : CMF_SHIP.euro.includes(id) ? "euro" : "other"];
  return Math.round(method[2] * rate * vat * 100) / 100;
}
