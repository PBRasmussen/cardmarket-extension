# AGENTS.md

Briefing for AI coding agents (Claude, Codex, etc.) starting a fresh session on this repo. Read this first; it captures what earlier sessions learned so you don't have to rediscover it.

> This repo is **public**. Never commit secrets, API keys, tokens, cookies, account names, want-list IDs or other personal data — not in code, comments, commit messages, PR text or this file.

## What this is

**Cardmarket Filter** — a personal Firefox extension (desktop **and Android**) that improves shopping for Magic: The Gathering on https://www.cardmarket.com. One user, UK-based, buys **English-language products only** and always wants **Signed = No** and **Altered = No**. Don't add options for non-English languages or signed/altered cards; they were removed on purpose.

Feature list for users: see `README.md`. Related repo: [PBRasmussen/mtg-tools](https://github.com/PBRasmussen/mtg-tools) (the "booster finder" web app, `boosters/`), which is the source of the postage data.

## Repo layout

```
extension/            the extension itself (zip the *contents* of this folder to package)
  manifest.json       MV3; gecko id cardmarket-filter@patrick.personal; update_url → GitHub Pages
  early.js            document_start: adds a "prehide" class so filtered rows don't flash
  content.css         all styles (early-loaded)
  content.js          listing filter, grid view, row helpers, ♡ Want buttons, camera pop-up, CSV
  presets.js          presets bar, quick filters, Signed/Altered forcing, gallery restyle,
                      non-standard booster hiding, phone "Filters" FAB
  scroll.js           endless scroll + "Wants only" merge (idWantslist fetches)
  wants.js            reads the user's want lists, Wants-only chip, Active want list dropdown
  addwant.js          add-to-want-list from a product page form (English, foil from quick filter)
  shipdata.js         var CMF_SHIP — postage tables bundled from mtg-tools
  booster.js          booster product pages: English/UK params, Buying N, real P&P, per-pack sort
  boosterlist.js      booster lists: "Real price" (1 pack, any country, incl. P&P)
  boostersellers.js   booster pages: "Also among the cheapest for N other boosters" (mtg-tools' published data/*.json from GitHub Pages, overridden per booster by newer prices the extension reads itself: storage keys `bs:<slug>`, plus `bsRun`/`bsBlocked`; 3 s between requests, stops when Cloudflare blocks)
  wantprices.js       want-list pages: Price / Check all prices / targets
  sellerwants.js      "♥?" seller check (how many of your wants a seller has)
  pageinfo.js         "Copy page info" button for live markup checks (options page, off by default)
  popup.html/.js      toolbar popup settings
  options.html/.js    options page (Firefox add-ons settings): show CSV / Copy page info buttons
.github/workflows/release.yml   sign + publish pipeline
```

No build step, no dependencies, no background script. Content scripts (manifest `content_scripts[1]`, in the order listed there) share one sandbox, so **top-level `function` declarations are global across files** — e.g. `cmfIsProductPage`, `cmfIsProductList`, `cmfFindResults`, `cmfRowKey`, `cmfCantBuy` in `content.js` are used by other files. Keep the load order in mind when adding files.

State lives in `browser.storage.local` (presets, wants cache, activeWantList, grid, wantsOnly, endless, hideUnbuyable, boosterQty/Sort/UK, wantTargets, nonStandardWords, showCsv, showPageInfo, one-off migration flags like `seededEverything`, `nsWordsV2..V4`). Per-tab state (last preset applied, Real price cache) uses `sessionStorage`. When changing a default for existing installs, add a one-off migration flag rather than silently changing the default.

## Release / update pipeline

- Push (or merge) to `main` touching `extension/**` → `release.yml` sets version to `MAJOR.MINOR` from `manifest.json` + `github.run_number`, signs with `web-ext sign --channel unlisted`, deploys `.xpi` + `updates.json` + install page to GitHub Pages: https://pbrasmussen.github.io/cardmarket-extension/
- **Don't bump the patch version by hand**; bump MAJOR.MINOR only for notable releases.
- Signing secrets are repo Actions secrets (`AMO_JWT_ISSUER`, `AMO_JWT_SECRET`), set by the owner. Never ask for their values in chat or print them.
- `web-ext lint` needs `--self-hosted` (otherwise it errors on `update_url`).
- GitHub Actions on this public repo with standard runners costs nothing.
- Work on a branch and open a PR; the owner merges (or asks you to).

## Cardmarket DOM and behaviour (verified on the live site)

- Offer rows: `.article-row` (id `stockRow…`, or `articleRow…` on product pages); `.col-thumbnail` (camera), `.col-offer`, price in `.color-primary` — but some icons also have `color-primary`, so take the **first `.color-primary` whose text contains money**.
- P&P on a row: `.fonticon-shipping-methods` + `span.ms-1`. Price and P&P can be concatenated in text ("£4.89£1.97"); split with a money regex.
- Seller country: label "Item location: X". UK-only pages (`sellerCountry=13`) may lack it — fall back to the URL param.
- Can't-buy offers carry a tooltip starting "You cannot buy the offered item, because the seller does not ship to your country…". Hidden by default.
- Cart buttons exist twice (desktop + mobile, `d-none d-md-flex`); the real one sits next to a quantity `<select>`.
- Load more: `#loadMore` div wrapping `button#loadMoreButton` — click the **button** (`getElementById("loadMoreButton")`).
- Filter form is React; submits as POST to `/PostGetAction/User_Account_Filter_FilterUserInventory` (`idExpansions[]`, `idRarities[]`, `condition`, `idLanguages[]`, `minPrice`, `maxPrice`, `minAmt`, `isFoil`, `isSigned`, `isAltered`, `sortBy`).
- **Mobile filter pop-up is an HTML copy** (`Modal.setContent(#OffersFilterFormWrapper.innerHTML)`), rebuilt every open — UI injected into it must be rebuilt each time (see `liveBars` in `presets.js`).
- Product lists: rows `[id^='productRow']` in `.table-body`; "Page X of Y"; next link has aria-label "Next page". Gallery (`mode=gallery`): `a.card.galleryBox` inside `.col-12.col-sm-6…` in `.row`.
- Want lists: desktop `table.data-table` (`td.amount`, `td.name`, `td.expansion` icon labels, `td.condition` like "≥EXExcellent" — parse full names first, `cells[7]` foil, `td.buyPrice`); mobile `.accordion-item` with `.want-amount`, `.want-name`, `.wants-descriptionList` dt/dd. Links to `/Products/Singles/…` mean a specific printing (no set labels); only `/Cards/…` links need the set check.
- `?idWantslist=ID` on a seller's Singles page filters to that want list. **Empty want lists return everything** — skip lists with 0 items, and treat a result ≥ 90% of the unfiltered count as suspicious.
- The `amount` URL param on product pages does **not** filter by quantity; filter client-side.
- Cloudflare "Just a moment / Verify you are human" can block fetches. Agents must not attempt to solve it; stop and tell the user.

## Postage

- `shipdata.js` = mtg-tools `data/shipping.json` + `meta.json`: `shipping[countryId][weightBand][valueBand]` in EUR, value bands €25/50/75/100/150/200/300/500; `weightBand(n)`: 1 → 100 g, ≤5 → 250 g, else 500 g. UK country id is 13.
- Rates: `eurToGbp.uk = 0.8115`, `eurToGbp.eu = 0.8373`. The EU rate comes from a basket on 2026-12-25 (Poland, 5 packs: £16.26 shipping for €19.42); it was 0.833 in an earlier basket, so it drifts. mtg-tools still has 0.862, which is wrong.
- Cardmarket's P&P shown on list rows is **not** the real postage to the UK; the tables are.
- Data only covers up to 10 packs (500 g); booster.js offers quantities up to 36 and marks postage above 10 as an estimate (≈).
- Most EU sellers' offers add VAT on top of the listed price: `<sup class="vatWarning">&nbsp;1</sup>` right after the price's `.color-primary` (in both the desktop and mobile copies), with the tooltip "You have to pay an additional 20% VAT. The final amount will be shown in your shopping cart." There is no footnote. Confirmed on live singles and booster product pages. The same basket showed VAT is charged on articles + shipping (+ the small Trustee fee, which the extension leaves out), so `cmfPostage(country, price, n, vat)` (global, in booster.js) includes it. `cmfVatFactor(row)` (global, in content.js) reads it. **Always read prices with `cmfPriceText(el)`**, so the marker's digit can't run into the price.
- "Buying N" combines a seller's separate listings of the same booster (`plan()` in booster.js), topping up from their cheapest other listings.

## Testing

- No test suite in the repo. Earlier sessions used jsdom scripts and Playwright (Chromium) against saved page HTML for quick checks, and injected esbuild-bundled scripts into the live site via a browser tool with a small `browser.storage` shim to test against real pages.
- Always check both **desktop** and **phone** layouts (Chrome DevTools device toolbar works for the mobile UI).
- Quick desktop install: `about:debugging` → Load Temporary Add-on → `extension/manifest.json`.

## Agent environment notes (cloud sessions)

- The GitHub proxy in these sessions can't create repos, and GraphQL is blocked (so `gh pr create` fails) — open PRs with REST: `gh api repos/PBRasmussen/cardmarket-extension/pulls -f title=… -f head=… -f base=main -f body=…`. Actions secrets and Pages settings endpoints are blocked; workflow runs are readable (`gh api repos/…/actions/runs`).

## Open ideas (not done)

- Postage-aware cart; weights for other sealed products; presets bar on `/Cards/` pages.
- Sync non-standard booster words back to mtg-tools.
