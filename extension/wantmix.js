// Cardmarket Listing Filter — the cheapest mix of sellers for a want list
// Every extra seller means another lot of postage, so the lowest price for each card is
// rarely the cheapest way to buy them all. This starts from a few sensible sets of
// sellers and keeps adding, dropping or swapping one while that gets more of the cards,
// or the same cards for less. It isn't a full search: against one, on 300 made-up
// lists, it found the cheapest mix 293 times and was 0.15% dearer on average.

// Weight of an order of single cards. Cardmarket publishes the most cards it puts in a
// letter: 4 up to 20 g, 17 up to 50 g, 40 up to 100 g (help.cardmarket.com/en/ShippingCosts).
// This line meets all three exactly; above 40 cards it's an estimate (marked ≈).
const cmfCardGrams = n => 11 + 2.2 * n;
const cmfCardGramsKnown = n => n <= 40;

// wants: [{ amount, offers: [[seller, country, price incl. VAT, copies, VAT factor], …cheapest first] }]
// → { mix, simple }, each { orders: [{ seller, country, items: [{ i, n, cost }], cards, cost, post, total }], cards, total }
//   simple = the lowest price for every card, whoever sells it. null if nothing can be bought.
function cmfBestMix(wants) {
  // Sellers whose postage to the UK is known, and who are worth considering: the ones
  // with several of the cards, and for each card the cheapest to order it alone from
  const known = wants.map(w => w.offers.filter(([, country, price, , vat]) => cmfPostage(country, price, 1, vat, cmfCardGrams(1)) != null));
  const has = new Map();
  known.forEach((list, i) => list.forEach(([s]) => { if (!has.has(s)) has.set(s, new Set()); has.get(s).add(i); }));
  const candidates = new Set([...has].filter(([, set]) => set.size > 1).sort((a, b) => b[1].size - a[1].size).slice(0, 120).map(([s]) => s));
  known.forEach((list, i) => {
    const alone = ([, country, price, copies, vat]) => {
      const n = Math.min(copies, wants[i].amount);
      return price + (cmfPostage(country, price * n, 1, vat, cmfCardGrams(n)) ?? Infinity) / n;
    };
    for (const order of [list, [...list].sort((a, b) => alone(a) - alone(b))]) {
      let copies = 0, kept = 0;
      for (const o of order) {
        if (kept >= 4 && copies >= wants[i].amount) break;
        candidates.add(o[0]); kept++; copies += o[3];
      }
    }
  });

  // Sellers as numbers from here on: a set of sellers is an array of 0s and 1s
  const names = [...candidates], ids = new Map(names.map((s, k) => [s, k])), N = names.length;
  const about = [];   // [country, VAT factor]
  const offers = known.map(list => list.filter(([s]) => ids.has(s)).map(([s, country, price, copies, vat]) => {
    const k = ids.get(s);
    about[k] ||= [country, vat];
    return [k, price, copies];
  }));
  // Buy each card from the cheapest offers among the chosen sellers
  const count = new Array(N), cost = new Array(N);
  function score(chosen, onTake) {
    count.fill(0); cost.fill(0);
    let cards = 0, total = 0;
    for (let i = 0; i < offers.length; i++) {
      let need = wants[i].amount;
      for (const [k, price, copies] of offers[i]) {
        if (!chosen[k]) continue;
        const n = copies < need ? copies : need;
        count[k] += n; cost[k] += n * price; cards += n; need -= n;
        onTake?.(k, i, n, n * price);
        if (!need) break;
      }
    }
    for (let k = 0; k < N; k++) {
      if (!count[k]) continue;
      const post = cmfPostage(about[k][0], cost[k], 1, about[k][1], cmfCardGrams(count[k]));
      if (post == null) return { cards: 0, total: Infinity, chosen };
      total += cost[k] + post;
    }
    return { cards, total, chosen: chosen.map((_, k) => (count[k] ? 1 : 0)) };
  }
  // More cards first, then cheaper. While building a set up (missing > 0), a card still to
  // find counts as costing that much instead: otherwise one seller who has everything but
  // charges £16 postage beats two cheap letters before the second one is even looked at.
  let missing = 0;
  const better = (a, b) => missing ? a.total - missing * a.cards < b.total - missing * b.cards - 0.001
    : a.cards > b.cards || (a.cards === b.cards && a.total < b.total - 0.001);
  const flip = (set, k) => { const c = set.slice(); c[k] = c[k] ? 0 : 1; return c; };

  const deadline = Date.now() + 1500;   // long lists on a slow phone: settle for the best so far
  const late = () => Date.now() > deadline;
  // Add or drop sellers one at a time, keeping every change that helps
  function settle(p, inOnly = false, not = -1) {
    for (let last = null; p !== last && !late();) {
      last = p;
      for (let k = 0; k < N && !late(); k++) {
        if (k === not || (inOnly && !p.chosen[k])) continue;
        const q = score(flip(p.chosen, k));
        if (better(q, p)) p = q;
      }
    }
    return p;
  }
  function improve(p) {
    for (let last = null; p !== last && !late();) {
      last = p = settle(p);
      // Stuck: bring in one more seller, then drop whoever that makes unnecessary
      for (let k = 0; k < N && !late(); k++) {
        if (p.chosen[k]) continue;
        let q = score(flip(p.chosen, k));
        if (!q.chosen[k]) continue;
        q = settle(q, true, k);
        if (better(q, p)) p = q;
      }
    }
    return p;
  }

  const none = new Array(N).fill(0);
  const simple = score(new Array(N).fill(1));
  if (!simple.cards) return null;
  // Different starting points get stuck in different places: keep the best
  let mix = simple;
  const empty = { cards: 0, total: 0, chosen: none };
  const consider = p => { missing = 0; if (better(p, mix)) mix = p; };
  consider(settle(simple));
  for (const [guess, start] of [[4, empty], [0, mix], [10, empty], [0, empty], [2, empty], [25, empty]]) {
    if (late()) break;
    missing = guess;
    const p = improve(start);
    missing = 0;
    consider(guess ? improve(p) : p);
  }
  // Time left: change a few sellers of the best mix at random and settle again.
  // (Its own number sequence, so the same prices give the same answer.)
  let seed = 1;
  const random = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let tries = 0; tries < 150 && !late(); tries++) {
    let set = mix.chosen;
    for (let x = 0; x < 2 + tries % 3; x++) set = flip(set, random(N));
    consider(settle(score(set)));
  }
  // The same thing, spelled out
  const describe = p => {
    const orders = new Map();
    score(p.chosen, (k, i, n, c) => {
      if (!orders.has(k)) orders.set(k, { seller: names[k], country: about[k][0], items: [], cards: 0, cost: 0 });
      const o = orders.get(k), same = o.items.find(x => x.i === i);   // two listings of one card
      if (same) { same.n += n; same.cost += c; } else o.items.push({ i, n, cost: c });
      o.cards += n; o.cost += c;
    });
    for (const [k, o] of orders) {
      o.post = cmfPostage(o.country, o.cost, 1, about[k][1], cmfCardGrams(o.cards));
      o.total = o.cost + o.post;
    }
    return { orders: [...orders.values()].sort((a, b) => b.cards - a.cards || a.total - b.total), cards: p.cards, total: p.total };
  };
  return { mix: describe(mix), simple: describe(simple) };
}
