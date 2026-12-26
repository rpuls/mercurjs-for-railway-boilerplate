# BidRoom Auction Stage D — Griffin Admin Owner Tools

Baseline: master 5b0f2b9 (A3 merged). Branch: auction-d-admin-ui. Builder: DeepSeek V4.1 Flash.
Scope: admin-panel ONLY, plus ONE backend route (admin waive, below). No storefront/vendor changes.
Read repo AGENTS.md first. Installed-first: use existing admin-panel components/hooks/i18n patterns; no new deps.

## Context
Auction backend complete (A1–A3): entry fees, tiers, ledger, disputes, settings APIs exist under /admin/*. Admin panel has NO auction UI — owner confirmed acceptance entry fees via API/console. Stage D makes owner operations usable.

## Backend (one route)
POST /admin/entry-fee-payments/:id/waive — sets status waived (bidding unblocks; A3 ENTRY_FEE_BIDDING_STATUSES includes waived), writes ledger row (entry_fee/waived, amount 0 or fee amount per A2 revoke precedent — match it), idempotent, 409 if already confirmed/refunded. Admin auth as existing admin routes.

## Admin UI pages (sidebar: Auctions section)
1. Entry Fees queue: GET /admin/entry-fee-payments?status=pending_confirmation (filter tabs: pending/confirmed/waived/rejected/refunded). Columns: customer, auction/product, amount+VAT, transfer_reference, created. Actions: Confirm, Reject, Waive (confirm dialogs; reject/waive optional note).
2. Tier Purchases queue: GET admin tier list; Confirm payment, Assign (free, choose vendor+product+tier+duration), Revoke. Show slot occupancy/cap/queue position when API provides.
3. Disputes queue: list, detail (evidence text/file_refs), Decide (uphold/reject + note).
4. Ledger: GET /admin/ledger with filters (type/status/date), read-only table, totals row. No edit/delete UI ever.
5. Settings: GET/PUT /admin/platform-settings — entry fee default/min/max, duration bounds, tier prices + slot caps, dispute refund days, bidder suspension threshold, base listing free toggle. Numeric validation mirroring backend CHECKs; save diff only.
6. Vendor billing: per-vendor base-listing-free toggle (PUT vendor billing endpoint from A2).
7. Auctions list (read-only + Cancel action): status filter, winner/deadline columns.

## Rules
- i18n EN+AR complete for new keys (admin pattern), no missing keys.
- Error handling preserves API code/status (Stage B client pattern); no Polish fallback strings.
- Money integer EGP, VAT shown where API provides.
- Empty/loading/error states on every page. No fake data.

## Verification (builder, local stack)
Seed fixtures via existing harness patterns; screenshot each page + one confirm flow end-to-end (pending fee → confirm → storefront unblocks or API status), waive flow, settings save+reload, ledger filter. Build admin-panel preview passes; tsc no new errors in auction files. Clean fixtures; report deviations.
Commit on branch, do not push/merge. Report: files, screenshots path, test results, deviations.
