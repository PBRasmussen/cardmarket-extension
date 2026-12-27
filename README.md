# Cardmarket Filter (Firefox extension)

A personal Firefox extension (desktop and Android) that makes Cardmarket nicer to shop on for Magic: The Gathering.

## Features

**Singles pages**
- **Presets bar** that replaces Cardmarket's Filter/Wants panel: saved filter presets (built in: *Everything* and *All Extras*), plus quick filters for Foil, Language (English/Any), Rarity and Sort. *All filters* brings Cardmarket's own panel back.
- Signed and Altered are always set to *No*.
- **Wants only**: on a seller's page, asks Cardmarket for that seller's offers matching each of your want lists and merges them (empty lists are skipped).
- **Active want list** and a **♡ Want** button on each single (English, foil from the Foil quick filter); hidden for cards already on a list.
- On phones, a single **Filters** button replaces Cardmarket's floating Filter/Wants pill.

**Everywhere**
- **Endless scroll** and a **grid view** (2 across on phones), with the camera picture working on copied-in rows.
- Offers you can't buy (seller doesn't ship to you) are hidden.
- Optional buttons, off until ticked on the extension's options page (Firefox's add-ons settings): **CSV** export of matching offers, and **Copy page info** for troubleshooting.
- **♥?** next to any seller: how many of your wants they have.

**Boosters**
- Booster pages: English only, optional **UK sellers only**, a **Buying N** quantity filter, real P&P per pack for that quantity (marked ≈ where the weight could tip it into a dearer method, mostly 12–14, 26–29 and over 50 packs), VAT that some EU sellers add included, a seller's separate listings combined, and a default **cheapest per pack** sort (loads every offer first).
- Booster pages: **Also among the cheapest for N other boosters** under a seller, for combining an order (tap for the list). Starts from the booster finder's saved prices; any a week or more old are refreshed from Cardmarket, a few per booster page you open, or all at once with **Update all now**.
- Booster and booster box pages: **Cards in this pack** lists each slot with links to its cards on Scryfall, from the booster finder's data.
- Booster lists: hides non-standard boosters (welcome, promo, sample, prerelease, Secret Lair…; editable in the popup) and a **Real price** button showing the cheapest single English pack including P&P.

**Other sealed products** (boxes, bundles, decks, sleeves…)
- The same as booster pages: VAT and real P&P included, **Buying N**, cheapest first, combined-order sellers, and **Real price** on their lists. Postage uses an estimated weight (marked ≈), which you can correct on the product's page.

**Prices with VAT** (singles and sellers' pages)
- Offers marked ¹ show the price with VAT added ("£1.20 incl. VAT"), in the list and the grid. The max price filter, CSV and cheapest-first order on a card's page use it too. P&P stays separate.

**Price history and targets** (sealed products)
- The cheapest price for one, including VAT and P&P, is remembered whenever a product's prices are read: "down £6.00 since 18 Dec". Set a target on the product's page and anything at or below it turns green, on lists too.

**Want lists**
- **Where to buy**: after **Check all prices**, the cheapest mix of sellers for the whole list including VAT and P&P (marked ≈ above 40 cards from one seller), then the sellers who have the most of it.
- Cards are matched by printing, not just by name.
- **Price** per card / **Check all prices** with a total (cheapest English offer matching the want's sets, condition and foil), plus per-card target prices.

**Backup and restore** is on the extension's options page, to move your presets, targets, weights and settings between devices.

Postage rates come from Cardmarket's shipping cost data and are bundled in `extension/shipdata.js`; refresh them with `node tools/update-shipping.mjs`.

## Automatic signing and updates

Every push to `main` that changes `extension/` runs `.github/workflows/release.yml`, which:

1. sets the version to `MAJOR.MINOR` from `extension/manifest.json` plus the run number (no manual bumping),
2. signs it with Mozilla as an unlisted (private) add-on,
3. publishes the signed `.xpi`, `updates.json` and an install page to GitHub Pages:
   **https://pbrasmussen.github.io/cardmarket-extension/**

Installed copies read `updates.json` (the manifest's `update_url`) about once a day and update themselves. The install page always has the latest version for a fresh install.

One-time setup: the repo must be **public** (GitHub Pages on a free account), **Settings → Pages → Source: GitHub Actions**, and two **Actions secrets**, `AMO_JWT_ISSUER` and `AMO_JWT_SECRET`, from https://addons.mozilla.org/developers/addon/api/key/.

## Install

Open **https://pbrasmussen.github.io/cardmarket-extension/** and install the latest signed `.xpi`.

- **Desktop:** click the download link, or Add-ons → gear → *Install Add-on From File*.
- **Android:** download it, then Settings → About Firefox, tap the logo 5 times, then Settings → *Install Extension from File*.

After that it updates itself. For a quick desktop test without signing: `about:debugging` → This Firefox → *Load Temporary Add-on* → pick `extension/manifest.json`.

Notes for AI agents working on this repo are in `AGENTS.md`.
