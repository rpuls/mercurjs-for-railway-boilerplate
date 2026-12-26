# BidRoom Auction UI Patch — shipped / waived / confirm-receipt

Baseline: master 5b0f2b9. Branch: auction-ui-patch. Builder: DeepSeek V4.1 Flash.
Scope: storefront + vendor-panel ONLY. No backend changes (A3 APIs exist).
Read repo AGENTS.md first. Installed-first, no new deps.

## Why (production acceptance 2026-12-23)
iPhone auction went winner_confirmed → shipped via API, but storefront showed "ENDED — RESULT PENDING", no shipped status, no buyer confirm-receipt button; My Bids Won had no action. Known A3 UI follow-ups.

## Storefront
1. Add `shipped` (+ winner_confirmed, completed if missing) to auction types, status format/labels (EN+AR strings), auctions page, detail page, My Bids.
2. Winner view: when winner and status winner_confirmed/shipped, show status + "Confirm receipt" button → POST /store/auctions/:id/confirm-receipt → completed state. Idempotent handling; error code mapping.
3. Entry fee: `waived` unblocks bidding/Buy Now same as confirmed (entryFeeBlocked + modal states + My Bids/fees labels).
4. Ended-live label only when truly awaiting close; winner_pending/winner_confirmed/shipped/completed show real status, never "result pending".

## Vendor panel
5. `shipped` in hooks/types/utils/detail: status badge/label EN+AR, mark-shipped button visible when winner_confirmed (POST /vendor/auctions/:id/mark-shipped), shipped timestamp shown; confirm-receipt flow unchanged.

## Verification
Local stack fixtures through full lifecycle: live → winner_pending → winner_confirmed → shipped → buyer confirm → completed; waived-fee buyer can bid. Screenshots storefront detail/My Bids at shipped+completed, vendor detail at winner_confirmed+shipped. Builds pass (storefront next build, vendor build:preview); no new tsc errors in touched files. Clean fixtures.
Commit on branch, do not push/merge. Report deviations.
