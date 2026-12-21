# BidRoom Auction Module — Stage 1 Spec

Baseline: `master` at `9ffff22`. Read repo-root `AGENTS.md` first.
Decisions locked by Youssef 2026-12-20 (25 answers + 6 follow-ups).
Builder commits on a branch per stage; no push/merge — Youssef pushes,
Muse gates each stage before the next starts.

## Business model (locked — do not re-litigate)

- **The platform holds no money. No escrow, no commission on sales, no
  seller payouts.** Phone money moves directly buyer ↔ vendor.
- Revenue: (a) consumer **entry fees** to bid, (b) vendor **listing/tier
  fees** for placement. Both collected manual-transfer + owner
  confirmation at launch (ledger-recorded); payment gateway plugs in later
  behind the same ledger interface.
- Entry fee: flat per auction, default **50 EGP**, owner-set min **20** /
  max **200**, vendor chooses within bounds per listing. Platform keeps
  100%. **VAT 14% included** in displayed fee (record VAT portion =
  fee × 14/114). Non-refundable win or lose; automatic refund only on
  vendor/platform cancellation. Charged at **first bid attempt** with an
  explicit confirmation modal.
- Base listing: free at launch when the owner enables it for a vendor
  (owner-configurable per vendor); tiers are the revenue. Revisit later.
- Winner flow: platform reveals contact details to both sides after win;
  payment arrangement is the vendor's per-listing choice (e.g. prepaid
  transfer vs cash on delivery); **vendor confirms receipt in-panel
  before shipping** where prepaid. Winner window **48h**, then
  second-chance offer to runner-up, then relist. Repeat non-payers banned.
- Shipping: buyer pays, shown on listing if the vendor offers shipping;
  settled directly between buyer and vendor.
- Disputes: owner or his team decides. Upheld = vendor refunds within
  owner-set X days or loses selling rights; platform refunds the entry
  fee as goodwill. No funds are held, so enforcement is account-level.
- Mechanics: timed auctions first (live events later; emit bid events
  from day one). Vendor-chosen duration within owner bounds (default
  1–7 days), start immediately on publish or scheduled. Reserve price +
  Buy Now optional; **Buy Now disappears after first bid**. Increments:
  auto-tiered menu (<5k: 50, 5–15k: 100, 15–30k: 250, >30k: 500 EGP)
  plus vendor custom increment. Anti-sniping: bid in last 5 min extends
  5 min, max 30 min total extension. **No bid retraction** (owner cancel
  only). **Vendor cannot bid on own listing** (hard rule).
  Notifications in-app + email at launch.
- Top tiers (vendors pay): **Tier 1** Homepage Featured row, **Tier 2**
  Category top + badge, **Tier 3** Search boost + badge. Duration per
  auction or fixed 24h/72h/7d (vendor chooses). Self-buy request + owner
  payment confirmation activates; owner can assign free tiers manually.
  Manual/prepaid at launch. **Capped slots, first-paid first-shown,
  queue when full.** Badge wording: **"Featured"**. Owner can revoke on
  dispute. Tier prices are owner-configurable placeholders.
- Currency EGP only. Amounts stored as integer EGP (no piasters).
  Arabic + English; RTL lands with redesign, but all new UI strings go
  through the existing i18n pattern — no hardcoded copy in components.

## Architecture constraints

- Custom Medusa module in `backend/src/modules/auction/` (currently
  empty except README), registered in `medusa-config.ts`. Follow Medusa
  2.11 module conventions: models via `model.define`, module service,
  links to Product and Seller/Customer via `backend/src/links/`,
  workflows where multi-step, subscribers for notifications, scheduled
  job in `backend/src/jobs/` for closing/expiry.
- **No Redis in production** (event bus / workflow engine are in-memory
  unless `REDIS_URL` set): do not depend on Redis for correctness.
  Closing/expiry via a 1-minute scheduled job in the backend process.
  Bid integrity via database transaction + row lock
  (`SELECT ... FOR UPDATE` on the auction row) — never in-memory locks.
- **Backend build warning:** master backend rebuild fails on Railway
  (known since `1ab3c89`); the live backend runs an older deployment.
  Stage A must first verify `pnpm build` passes locally in `backend/`
  and report the Railway failure cause if reproducible. Do not change
  Mercur/Medusa versions. Migrations must be additive and reversible;
  existing data (11 demo listings, 3 vendors) must survive.
- Installed-first: audit installed packages before proposing any new
  dependency; new deps need Youssef's explicit approval.
- Every money-adjacent action writes a ledger row (entry fee, tier fee,
  listing fee, refund) with actor, amount, VAT portion, status, and
  manual-transfer reference. Ledger is append-only; corrections are new
  rows, never edits.

## Data model

- `auction`: id, product_id (link), seller_id, status
  (draft|scheduled|live|ended|winner_pending|winner_confirmed|completed|
  no_sale|reserve_not_met|cancelled), starting_price, reserve_price?,
  buy_now_price?, increment_mode (tiered|custom), custom_increment?,
  entry_fee, starts_at, ends_at, original_ends_at, extension_seconds_used,
  anti_sniping_enabled, payment_arrangement (prepaid|cod|either),
  shipping_fee?, winner_customer_id?, winner_bid_id?, second_chance_
  customer_id?, second_chance_expires_at?, created/updated.
- `bid`: id, auction_id, customer_id, amount, idempotency_key (unique),
  created_at. Immutable; no update/delete API.
- `entry_fee_payment`: id, auction_id, customer_id, amount, vat_amount,
  status (pending_confirmation|confirmed|refunded|waived),
  transfer_reference?, confirmed_by?, confirmed_at?, refund_reason?
- `tier_purchase`: id, seller_id, product_id/auction_id, tier (1|2|3),
  duration_kind (per_auction|24h|72h|7d), price, status
  (requested|paid_confirmed|active|queued|expired|revoked|refunded),
  starts_at?, ends_at?, queue_position?, assigned_by (vendor|owner),
  transfer_reference?, confirmed_by?
- `platform_setting`: key/value for entry-fee default/min/max, tier
  prices per duration, tier slot caps, dispute refund days, duration
  bounds, base-listing-free default. Owner-editable in admin.
- `vendor_billing_profile`: seller_id, base_listing_free (bool, owner-set).
- `dispute`: id, auction_id, opened_by (buyer|vendor), reason, evidence
  (text + file refs), status (open|upheld|rejected|resolved), decided_by,
  decision_note, refund_due_at?, resolved_at?
- `notification` events via existing notification module (feed + email
  channels already configured): outbid, ending_soon, won, second_chance,
  entry_fee_confirmed, tier_activated, dispute_opened/decided.

## Stage A — Backend module + APIs (builder: Carbon, one session)

1. Module + models + migrations + links (Product, Seller, Customer).
2. Store APIs: list live auctions (with current price, bid count,
   ends_at, tier badge), auction detail, place bid (auth customer;
   entry-fee confirmed check; min-next-bid validation; own-listing
   rejection; idempotency), request entry-fee payment (transfer
   reference), my bids, my entry fees, winner contact reveal (only
   winner + seller, only after end), open dispute.
3. Vendor APIs: create/edit auction on own product, cancel own auction
   (triggers entry-fee refunds), confirm receipt, request tier purchase,
   my tier purchases/queue position.
4. Admin APIs: platform settings CRUD, entry-fee/tier payment
   confirmation queue, assign/revoke free tiers, cancel any auction,
   dispute queue + decision, vendor base-listing-free toggle, ledger list.
5. Jobs: close ended auctions (winner selection, reserve check,
   second-chance offer + expiry, relist flag), ending-soon notifications,
   tier activation from queue when a slot frees, tier expiry.
6. Events emitted for every bid/close/win (realtime-ready; storefront
   polls in Stage C).
7. Tests: bid race (two concurrent bids, one wins cleanly), entry-fee
   gate, own-listing rejection, anti-sniping cap, reserve not met,
   second-chance expiry, tier slot cap + queue promotion, cancellation
   refunds. Report test output verbatim.

Gate A: Muse reviews diff + tests from pushed branch; no UI yet.

## Stage B — Vendor panel

- Create auction from product: starting price, reserve, Buy Now,
  increment menu + custom, entry fee within bounds, duration/start
  scheduling, payment arrangement, shipping fee.
- Auction list with status, current bid, ends countdown; cancel action.
- Tier purchase flow: choose tier + duration, see price + slot/queue
  state, submit transfer reference; status tracking.
- Winner handling: contact details, confirm receipt, mark shipped.
- Strings via existing i18n; BidRoom branding rules unchanged
  (Powered by Griffin stays).

Gate B: screenshots + Muse click-through on local stack.

## Stage C — Storefront

- Auction cards (current price, bid count, countdown, Featured badge)
  in home Featured row (Tier 1), category top (Tier 2), search boost
  (Tier 3 — applies when search/filters return; until then ordering
  boost in category listing).
- Auction detail: bid history, min next bid, increment display, entry-fee
  confirmation modal on first bid attempt, manual-confirm pending state,
  Buy Now until first bid, countdown with anti-sniping extension notice.
  Poll every 5–10s while live (no websockets this stage).
- My Bids page: active/won/lost, entry fees paid, winner contact reveal,
  dispute open form.
- Keep layout anatomy close to the client prototype (hero search, brand
  strip, live auctions grid, bid modal, My Bids, notifications) — visual
  skin waits for brand kit; do not invent a new identity.

Gate C: Muse verifies live after merge (demo auction end-to-end).

## Stage D — Admin (Griffin) owner tools

- Settings page: entry-fee default/min/max, tier prices + slot caps,
  dispute refund days, duration bounds.
- Payment confirmation queues (entry fees, tier purchases) with
  transfer references; one-click confirm/reject.
- Tier management: active/queued assignments, assign free tier, revoke.
- Disputes queue with evidence and decision actions.
- Ledger view (all fee movements, filterable).
- Vendor billing toggle (base listing free).

Gate D: Muse verifies; then real-money readiness review (manual-confirm
operations, refund handling, terms copy) before client launch.

## Explicitly out of scope

Escrow/held funds, commission on sales, payment gateway integration,
live-event bidding, websockets, proxy/max bidding, chat support,
redesign/RTL skin, panel reskin. Each is its own later stage.
