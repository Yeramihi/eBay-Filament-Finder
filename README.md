# eBay Filament Finder 1.6

Chrome extension for finding filament variants and comparing listing prices on eBay UK and US.

Version 1.6 is developed on `work/1.6`, based on the complete 1.5.5 release. It adds stock-aware regular bulk offers, a minimum-spend sort, live selected-variant highlighting and tile selection, Share deal, and an expanded searchable guide and interactive Tutorial. Experimental Gemini Nano attribute extraction and price-per-kilogram sorting were removed; all pricing and offer calculations remain deterministic and item-based. Version 1.5.5 remains the released baseline on `main`.

## Main features

- Variant search with optional listing-title search, always combined with AND.
- AND/OR/NOT, !, brackets, quoted phrases and non-empty % wildcards. OR binds before AND; explicit brackets override grouping.
- Whole-word, case-insensitive matching; shared spelling, plural and dash normalisation.
- Live grouping feedback for typing and pasting, submit-time error messages, clear and help controls, and a 512-character limit per field.
- Automatic scan enabled by default, gated by filament detection. New or expired listings are retrieved; fresh cache is reused. Stop/Escape pauses processing until Scan resumes it.
- Background, Visible tabs and Mixed scan modes, with manual verification recovery.
- Automatic caching requires filament in the listing title or description. Manually opening an unrelated listing panel explicitly includes it. Listing pages also offer Remove from cache.
- Separate Results, Not recognised types, Auctions, Hidden and Out of stock categories. Auctions start collapsed and prices are current bids.
- On listing pages, the selected eBay variant is highlighted and scrolled into view on load and selection changes. Clicking anywhere on its tile selects the variant.
- Compact Tiles show listing/variant names and the selected sort value; click ⓘ for all other details. Share deal sits at the right of the shared action row.
- List, Tiles and Photos views. The View button cycles them and saves search/listing preferences independently.
- Individual purchase, Bulk: item price, Bulk: minimum spend required and Mixed bulk average estimates, including supported coupons, caps, quantity offers and percentage-tier banners. Regular bulk offers are limited by known stock for that exact variant. Choose the sort type separately from its ↑ / ↓ order; bulk tiles show the qualifying quantity and estimated minimum spend.
- Persistent marketplace-specific cache; current retention applies to existing entries using their original retrieval timestamps, including open search results. Configurable retention, per-listing actions, hidden listings, price-change notices and storage controls.
- Batched loading and windowed rendering for large saved collections. Filters and sorting use all loaded rows.

## Sharing deals

Click **Share deal** on a result or variant in List, Tiles or Photos view. Edit the prepared message, copy the message/link, or open Facebook, Reddit, Snapchat, WhatsApp or Telegram. Each platform controls its own login and composer; the user finishes posting or sending there. Facebook, Snapchat, Instagram and Reddit have **copy + open** buttons: these copy the full edited message and link before opening the platform. Paste the text there if the platform does not fill it in. If clipboard access is denied, the panel explains how to copy manually and provides an explicit Open link. No account connection, social SDK or additional extension permission is required.

The clean eBay link keeps the selected variant and drops tracking parameters. Prepared text uses the same price calculations as the finder, includes recognised quantity requirements/coupon conditions and warns about unknown postage or stock. Link previews and images come from the platform and eBay; the finder does not upload an image or control those previews. WhatsApp and Telegram receive the full message directly. Reddit receives a text-post URL with the first message line as its title and the full message plus link in the body; because Reddit interfaces can ignore body parameters, its button also copies the text for pasting. Facebook and Snapchat receive the listing link, with the full message copied for the user to paste. Instagram opens with the message copied for manual pasting.

## User documentation

- `html/guide.html`: complete 1.6 guide, search examples, controls, defaults and troubleshooting.
- `html/whats-new.html`: 1.6 release overview.
- `WHATS-NEW-1.6.txt`: plain-text release notes for submission.
- `WHATS-NEW-1.5.5.txt`: previous release notes.

The guide preserves real screenshots captured on 12 November 2026 and labels their capture date. Some controls in those images predate 1.5.5; the guide text documents the current behaviour.

## Validation

Run `node --test tests/*.test.cjs`. The suite checks bundled page links, version labels, manifest resources and that a generated Chrome Web Store ZIP contains runtime files without development-only controls.

## Packaging

`ebay-filament-finder-1.6.zip` is built with `python3 scripts/package.py ebay-filament-finder-1.6.zip`. It contains `manifest.json` at the archive root plus runtime JavaScript, styles, HTML and images. It excludes tests, Git data, store artwork and prior archives. The packager removes marked development-only code and the unpacked development version name. Archives are ignored by Git; release source is committed and pushed to its version branch.

The manifest includes access to eBay’s separate description host (`*.ebaydesc.com`) so relevance checks can read the seller’s listing description.

## History and workflow

The original import was version 1.3, preserved by tag `v1.3`. Version branches follow `work/<version>` and start from the latest `origin/main`; see `AGENTS.md` for standing commit and synchronisation instructions.
