# eBay Filament Finder 1.6

Chrome extension for finding filament variants and comparing listing prices on eBay UK and US.

Version 1.6 is developed on `work/1.6`, based on the complete 1.5.5 release. It adds guide search, navigation highlighting, a practical buying walkthrough and an interactive Tutorial on eBay search and listing pages. Each result or variant also has Share deal, with an editable message, a clean variant link and platform sharing links. Version 1.5.5 remains the released baseline on `main`.

## Main features

- Variant search with optional listing-title search, always combined with AND.
- AND/OR/NOT, !, brackets, quoted phrases and non-empty % wildcards. OR binds before AND; explicit brackets override grouping.
- Whole-word, case-insensitive matching; shared spelling, plural and dash normalisation.
- Live grouping feedback for typing and pasting, submit-time error messages, clear and help controls, and a 512-character limit per field.
- Automatic scan enabled by default, gated by filament detection. New or expired listings are retrieved; fresh cache is reused. Stop/Escape pauses processing until Scan resumes it.
- Background, Visible tabs and Mixed scan modes, with manual verification recovery.
- Automatic caching requires filament in the listing title or description. Manually opening an unrelated listing panel explicitly includes it. Listing pages also offer Remove from cache.
- Separate Results, Not recognised types, Auctions, Hidden and Out of stock categories. Auctions start collapsed and prices are current bids.
- Compact Tiles show listing/variant names and the selected sort value; click ⓘ for all other details. Share deal sits at the right of the shared action row.
- List, Tiles and Photos views. The View button cycles them and saves search/listing preferences independently.
- Individual purchase, Bulk purchase and Mixed bulk average estimates, including supported coupons, caps, quantity offers and percentage-tier banners.
- Persistent marketplace-specific cache; current retention applies to existing entries using their original retrieval timestamps, including open search results. Configurable retention, per-listing actions, hidden listings, price-change notices and storage controls.
- Batched loading and windowed rendering for large saved collections. Filters and sorting use all loaded rows.

## Sharing deals

Click **Share deal** on a result or variant in List, Tiles or Photos view. Edit the prepared message, copy the message/link, or open Facebook, Reddit, Snapchat, WhatsApp or Telegram. Each platform controls its own login and composer; the user finishes posting or sending there. Facebook, Snapchat, Instagram and Reddit have **copy + open** buttons: these copy the full edited message and link before opening the platform. Paste the text there if the platform does not fill it in. If clipboard access is denied, the panel explains how to copy manually and provides an explicit Open link. No account connection, social SDK or additional extension permission is required.

Generated posts use plain text and emojis: a product heading, identifiable selected-variant attributes, estimated individual and bulk prices, required quantities and the actual calculated order total, offer/coupon conditions, one direct variant link and a localised price-check time with timezone. Prices use the browser locale and marketplace currency. Every post ends with “🔍 Found with eBay Filament Finder – a free Chrome extension.” Bulk totals come from the pricing engine before per-item rounding; offer selection and existing price calculations are unchanged.

Optional product extraction uses Chrome’s built-in Prompt API locally. Availability is checked for each post. Only the listing title and selected variant text are sent to the local model, which returns structured, evidenced attributes or null. Dedicated product fields take priority. No pricing, offer, URL or final-post generation is delegated to the model. The normal post is available immediately, using the original title and selected variant when extraction is not ready. Late results do not overwrite edited or already-copied posts.

When a model is downloadable, **Set up local product details** opens a bundled setup page. Its explicit **Download local model** button calls Chrome’s supported API under a user gesture, displays download progress, and leaves sharing usable while Chrome downloads. No AI permission, cloud API, API key or third-party AI server is used. Unsupported browsers, download failures, invalid model output and inference failures retain the deterministic fallback. This feature is optional; the extension still supports its existing minimum Chrome version.

Facebook, Snapchat and Instagram use a copied-message handoff. Reddit also receives a text-post draft; WhatsApp and Telegram receive prepared text. Edited posts keep the direct variant link and mandatory attribution without duplicate links. Link previews remain controlled by the platform and eBay; no image is uploaded.

## User documentation

- `html/guide.html`: complete 1.6 guide, search examples, controls, defaults and troubleshooting.
- `html/whats-new.html`: 1.6 release overview.
- `WHATS-NEW-1.5.5.txt`: plain-text release notes for submission.

The guide preserves real screenshots captured on 12 November 2026 and labels their capture date. Some controls in those images predate 1.5.5; the guide text documents the current behaviour.

## Validation

Run `node --test tests/*.test.cjs`. Release checks also validate bundled page links, version labels, manifest resources and ZIP integrity.

## Packaging

`ebay-filament-finder-1.5.5.zip` contains `manifest.json` at its root, plus runtime JavaScript, styles, HTML and images. It excludes tests, Git data, development files, store artwork and previous ZIPs. Archives are ignored by Git; release source is committed and pushed to its version branch.

The manifest includes access to eBay’s separate description host (`*.ebaydesc.com`) so relevance checks can read the seller’s listing description.

## History and workflow

The original import was version 1.3, preserved by tag `v1.3`. Version branches follow `work/<version>` and start from the latest `origin/main`; see `AGENTS.md` for standing commit and synchronisation instructions.

### AI processing settings and development tools

Settings → **AI analysis limits** controls records per request and parallel
sessions separately for Scan, Cache catch-up, Filtered results, and Listing page.
Changes apply to newly queued work. Listing visits cache all fresh variants, but
queue AI analysis only for variants matching the restored filter. Newly opened listing pages take priority
over older listing batches waiting for a session; running requests finish first.

The unpacked development manifest has a version name ending in `-dev`:
- **Terminate all AI sessions (dev)** beside the analysis status aborts session
  creation, destroys tracked sessions, cancels waiting work, and immediately allows new sessions. It does not restart the cancelled listing; opening or reloading a listing starts
  fresh analysis.
- **Inspect AI (dev)** on each variant opens an independent session and shows
  its exact request, raw response, validated attributes, and timing. It never
  updates the variant or cache, and can be used after terminating queued work.

Before publishing, create the extension archive with:

```sh
python3 scripts/package.py /path/to/ebay-filament-finder.zip
```

This strips development-only controls and message handlers and removes the
development version name. Do not use Chrome's generic Pack extension command
or zip the working folder directly for a store submission.
