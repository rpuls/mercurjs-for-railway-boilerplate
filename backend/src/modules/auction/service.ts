import {
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
} from "@medusajs/framework/utils"
import type { Context } from "@medusajs/types"
import { ulid } from "ulid"
import {
  Auction,
  AuctionStatus,
  Bid,
  Dispute,
  DisputeStatus,
  EntryFeePayment,
  EntryFeePaymentStatus,
  LedgerEntry,
  LedgerEntryStatus,
  LedgerEntryType,
  LedgerActorType,
  LedgerSourceType,
  PlatformSetting,
  TierPurchase,
  TierPurchaseStatus,
  VendorBillingProfile,
} from "./models"
import { PLATFORM_SETTING_DEFAULTS } from "./defaults"
import {
  ASSIGNED_BY_VALUES,
  AUCTION_CANCELLABLE_STATUSES,
  DURATION_KINDS,
  ENTRY_FEE_BIDDING_STATUSES,
  INCREMENT_MODES,
  NON_ENDED_BLOCKING_AUCTION_STATUSES,
  PAYMENT_ARRANGEMENTS,
  TIER_PURCHASE_STATUSES,
  TIER_VALUES,
  auctionIsEnded,
  badRequest,
  computeVat,
  conflict,
  forbidden,
  incrementFor,
  isEntryFeeRequestableStatus,
  isNonEmptyString,
  isOpenForBids,
  minNextBidFor,
  notFound,
  parseOptionalDate,
  parsePagination,
  paymentRequired,
  settingsMapFromRows,
  toInt,
  toNumberSetting,
  validateEnumValue,
  validateInteger,
} from "./helpers"
import type { NotificationRecord } from "./notifications"

const DAY_MS = 24 * 60 * 60 * 1000
const WINNER_WINDOW_MS = 48 * 60 * 60 * 1000
const ANTI_SNIPE_WINDOW_MS = 5 * 60 * 1000
const ANTI_SNIPE_EXTENSION_MS = 5 * 60 * 1000
const ANTI_SNIPE_MAX_MS = 30 * 60 * 1000

const LEDGER_ENTRY_TYPES = Object.values(LedgerEntryType)
const LEDGER_ENTRY_STATUSES = Object.values(LedgerEntryStatus)
const LEDGER_ACTOR_TYPES = Object.values(LedgerActorType)
const LEDGER_SOURCE_TYPES = Object.values(LedgerSourceType)
const ENTRY_FEE_STATUSES = Object.values(EntryFeePaymentStatus)
const AUCTION_STATUSES = Object.values(AuctionStatus)
const DISPUTE_STATUSES = Object.values(DisputeStatus)

function makeId(prefix: string): string {
  return `${prefix}_${ulid()}`
}

/**
 * Runs raw SQL through the transaction manager.
 *
 * MikroORM raw queries use positional `?` placeholders; the service writes
 * `$n` placeholders for readability. This converts them (including repeated
 * references such as `$12, $12`) into `?` and aligns the parameter array.
 */
async function exec(
  manager: any,
  sql: string,
  params: any[] = []
): Promise<any[]> {
  const ordered: any[] = []
  const text = sql.replace(/\$(\d+)/g, (_match, index) => {
    ordered.push(params[Number(index) - 1])
    return "?"
  })
  return await manager.execute(text, ordered)
}

async function lockAuction(manager: any, auctionId: string): Promise<any | null> {
  const rows = await exec(manager,
    `SELECT * FROM auction WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
    [auctionId]
  )
  return rows[0] ?? null
}

async function getSettingsMap(manager: any): Promise<Record<string, any>> {
  const rows = await exec(manager,
    `SELECT key, value FROM platform_setting WHERE deleted_at IS NULL`
  )
  return settingsMapFromRows(rows)
}

async function getBidRows(manager: any, auctionId: string): Promise<any[]> {
  return await exec(manager,
    `SELECT id, auction_id, customer_id, amount, created_at
       FROM bid
      WHERE auction_id = $1 AND deleted_at IS NULL
      ORDER BY created_at ASC, id ASC`,
    [auctionId]
  )
}

function summarizeBids(bidRows: any[]): {
  bidCount: number
  currentPrice: number | null
  highestBid: any | null
} {
  if (!bidRows.length) {
    return { bidCount: 0, currentPrice: null, highestBid: null }
  }
  let highest = bidRows[0]
  for (const b of bidRows) {
    if (Number(b.amount) > Number(highest.amount)) {
      highest = b
    }
  }
  return {
    bidCount: bidRows.length,
    currentPrice: Number(highest.amount),
    highestBid: highest,
  }
}

function anonymizedBidHistory(bidRows: any[]): any[] {
  const labels = new Map<string, string>()
  let next = 1
  for (const b of bidRows) {
    if (!labels.has(b.customer_id)) {
      labels.set(b.customer_id, `Bidder #${next}`)
      next += 1
    }
  }
  return bidRows
    .slice()
    .reverse()
    .map((b) => ({
      id: b.id,
      amount: Number(b.amount),
      created_at: b.created_at,
      bidder_label: labels.get(b.customer_id),
    }))
}

async function getActiveTier(
  manager: any,
  auction: { id: string; product_id: string },
  now: Date
): Promise<number | null> {
  const rows = await exec(manager,
    `SELECT tier
       FROM tier_purchase
      WHERE deleted_at IS NULL
        AND status = 'active'
        AND (starts_at IS NULL OR starts_at <= $2)
        AND (ends_at IS NULL OR ends_at > $2)
        AND (
          auction_id = $1
          OR (auction_id IS NULL AND product_id = $3)
        )
      ORDER BY tier ASC, created_at ASC
      LIMIT 1`,
    [auction.id, now, auction.product_id]
  )
  return rows[0] ? Number(rows[0].tier) : null
}

async function appendLedger(
  manager: any,
  entry: {
    type: string
    amount: number
    vat_amount: number
    status: string
    actor_type: string
    actor_id: string
    source_type: string
    source_id: string
    transfer_reference?: string | null
    note?: string | null
  }
): Promise<any> {
  const rows = await exec(manager,
    `INSERT INTO ledger_entry
       (id, type, amount, vat_amount, status, actor_type, actor_id,
        source_type, source_id, transfer_reference, note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING *`,
    [
      makeId("led"),
      entry.type,
      entry.amount,
      entry.vat_amount,
      entry.status,
      entry.actor_type,
      entry.actor_id,
      entry.source_type,
      entry.source_id,
      entry.transfer_reference ?? null,
      entry.note ?? null,
    ]
  )
  return rows[0]
}

async function insertPivot(
  manager: any,
  table: string,
  colA: string,
  valA: string,
  colB: string,
  valB: string
): Promise<void> {
  await exec(manager,
    `INSERT INTO ${table} (${colA}, ${colB}, id) VALUES ($1, $2, $3)`,
    [valA, valB, makeId("link")]
  )
}

async function isCustomerOwnListing(
  manager: any,
  auction: { seller_id: string },
  customerId: string
): Promise<boolean> {
  const rows = await exec(manager,
    `SELECT c.id AS customer_id, c.email AS customer_email,
            s.id AS seller_id, s.email AS seller_email,
            m.id AS member_id, m.email AS member_email
       FROM customer c
       LEFT JOIN seller s ON s.id = $2 AND s.deleted_at IS NULL
       LEFT JOIN member m ON m.seller_id = $2 AND m.deleted_at IS NULL
      WHERE c.id = $1 AND c.deleted_at IS NULL`,
    [customerId, auction.seller_id]
  )
  if (!rows.length) return false
  const normalize = (v: any) =>
    typeof v === "string" && v.trim() ? v.trim().toLowerCase() : null
  return rows.some((r: any) => {
    if (r.customer_id === r.seller_id || r.customer_id === r.member_id) {
      return true
    }
    const cEmail = normalize(r.customer_email)
    if (!cEmail) return false
    return cEmail === normalize(r.seller_email) || cEmail === normalize(r.member_email)
  })
}

async function loadSellerContact(manager: any, sellerId: string): Promise<any> {
  const rows = await exec(manager,
    `SELECT id, name, email, phone FROM seller WHERE id = $1 AND deleted_at IS NULL`,
    [sellerId]
  )
  const s = rows[0]
  if (!s) return null
  return {
    role: "seller",
    id: s.id,
    name: s.name ?? null,
    email: s.email ?? null,
    phone: s.phone ?? null,
  }
}

async function loadCustomerContact(manager: any, customerId: string): Promise<any> {
  const rows = await exec(manager,
    `SELECT id, first_name, last_name, email, phone
       FROM customer WHERE id = $1 AND deleted_at IS NULL`,
    [customerId]
  )
  const c = rows[0]
  if (!c) return null
  const name = [c.first_name, c.last_name].filter(Boolean).join(" ")
  return {
    role: "winner",
    id: c.id,
    name: name || null,
    email: c.email ?? null,
    phone: c.phone ?? null,
  }
}

function reserveMetFor(reservePrice: any, currentPrice: number): boolean | null {
  if (reservePrice === null || reservePrice === undefined) return null
  return currentPrice >= Number(reservePrice)
}

function effectiveWinnerCustomerId(auction: any): string | null {
  if (!auction) return null
  if (
    auction.status === AuctionStatus.WINNER_PENDING &&
    auction.second_chance_customer_id
  ) {
    return auction.second_chance_customer_id
  }
  return auction.winner_customer_id ?? null
}

function tierDurationEnd(durationKind: string, startsAt: Date): Date | null {
  switch (durationKind) {
    case "24h":
      return new Date(startsAt.getTime() + DAY_MS)
    case "72h":
      return new Date(startsAt.getTime() + 3 * DAY_MS)
    case "7d":
      return new Date(startsAt.getTime() + 7 * DAY_MS)
    case "per_auction":
    default:
      return null
  }
}

function isAuctionOpenForTier(row: any, now: Date): boolean {
  if (!row) return false
  if (row.status === AuctionStatus.SCHEDULED) return true
  if (row.status === AuctionStatus.LIVE) {
    return new Date(row.ends_at).getTime() > now.getTime()
  }
  return false
}

async function isPerAuctionTierTargetOpen(
  manager: any,
  purchase: any,
  now: Date
): Promise<boolean> {
  if (purchase.duration_kind !== "per_auction") return true
  if (purchase.auction_id) {
    const rows = await exec(manager,
      `SELECT status, ends_at FROM auction WHERE id = $1 AND deleted_at IS NULL`,
      [purchase.auction_id]
    )
    return isAuctionOpenForTier(rows[0], now)
  }
  if (purchase.product_id) {
    const rows = await exec(manager,
      `SELECT status, ends_at FROM auction
        WHERE product_id = $1 AND deleted_at IS NULL
          AND status IN ('scheduled','live')
        ORDER BY created_at DESC, id DESC LIMIT 1`,
      [purchase.product_id]
    )
    return isAuctionOpenForTier(rows[0], now)
  }
  return false
}

async function getCustomerEmail(manager: any, customerId: string): Promise<string | null> {
  const rows = await exec(manager,
    `SELECT email FROM customer WHERE id = $1 AND deleted_at IS NULL`,
    [customerId]
  )
  return rows[0]?.email ?? null
}

async function getSellerEmail(manager: any, sellerId: string): Promise<string | null> {
  const rows = await exec(manager,
    `SELECT email FROM seller WHERE id = $1 AND deleted_at IS NULL`,
    [sellerId]
  )
  return rows[0]?.email ?? null
}

async function getProductTitle(manager: any, productId: string): Promise<string | null> {
  if (!productId) return null
  const rows = await exec(manager, `SELECT title FROM product WHERE id = $1`, [productId])
  return rows[0]?.title ?? null
}

function tierEvent(name: "tier.activated" | "tier.expired", purchase: any) {
  return {
    name,
    data: {
      tier_purchase_id: purchase.id,
      seller_id: purchase.seller_id,
      product_id: purchase.product_id ?? null,
      auction_id: purchase.auction_id ?? null,
      tier: Number(purchase.tier),
      duration_kind: purchase.duration_kind,
      starts_at: purchase.starts_at ?? null,
      ends_at: purchase.ends_at ?? null,
      queue_position: purchase.queue_position ?? null,
    },
  }
}

async function tierNotificationRecord(
  manager: any,
  type: "tier_activated" | "tier_queued" | "tier_expired",
  purchase: any,
  emailCache: Map<string, string | null>
): Promise<NotificationRecord> {
  let email = emailCache.get(purchase.seller_id)
  if (email === undefined) {
    email = await getSellerEmail(manager, purchase.seller_id)
    emailCache.set(purchase.seller_id, email)
  }
  return {
    type,
    scope_id: purchase.id,
    user_id: purchase.seller_id,
    role: "seller",
    email,
    resource_type: "tier_purchase",
    data: {
      tier: Number(purchase.tier),
      duration_kind: purchase.duration_kind,
      starts_at: purchase.starts_at ?? null,
      ends_at: purchase.ends_at ?? null,
      queue_position: purchase.queue_position ?? null,
      auction_id: purchase.auction_id ?? null,
      product_id: purchase.product_id ?? null,
    },
  }
}

async function compactTierQueue(manager: any, tier: number): Promise<void> {
  const rows = await exec(manager,
    `SELECT id, queue_position FROM tier_purchase
      WHERE tier = $1 AND status = 'queued' AND deleted_at IS NULL
      ORDER BY queue_position ASC NULLS LAST, created_at ASC, id ASC`,
    [tier]
  )
  let position = 1
  for (const row of rows) {
    if (Number(row.queue_position) !== position) {
      await exec(manager,
        `UPDATE tier_purchase SET queue_position = $2, updated_at = now() WHERE id = $1`,
        [row.id, position]
      )
    }
    position += 1
  }
}

/**
 * Reconciles one tier's slot occupancy, activation queue and expiry. Must be
 * called inside a transaction; the advisory xact lock serialises concurrent
 * job runs / revoke / cancel requests for the same tier.
 */
async function reconcileTier(
  manager: any,
  tier: number,
  now: Date
): Promise<{
  events: any[]
  notifications: NotificationRecord[]
  activated: any[]
  expired: any[]
  queued: any[]
}> {
  await exec(manager, `SELECT pg_advisory_xact_lock(hashtext($1))`, [
    `auction_tier_reconcile_${tier}`,
  ])
  const settings = await getSettingsMap(manager)
  const cap = Math.max(0, toNumberSetting(settings, `tier.slot_cap.${tier}`))
  const events: any[] = []
  const notifications: NotificationRecord[] = []
  const activated: any[] = []
  const expired: any[] = []
  const queued: any[] = []
  const emailCache = new Map<string, string | null>()

  const expirePurchase = async (purchase: any) => {
    const updatedRows = await exec(manager,
      `UPDATE tier_purchase
          SET status = 'expired', queue_position = NULL, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [purchase.id]
    )
    const updated = updatedRows[0]
    expired.push(updated)
    events.push(tierEvent("tier.expired", updated))
    notifications.push(
      await tierNotificationRecord(manager, "tier_expired", updated, emailCache)
    )
  }

  const activatePurchase = async (purchase: any) => {
    const endsAt = tierDurationEnd(purchase.duration_kind, now)
    const updatedRows = await exec(manager,
      `UPDATE tier_purchase
          SET status = 'active', starts_at = $2, ends_at = $3,
              queue_position = NULL, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [purchase.id, now, endsAt]
    )
    const updated = updatedRows[0]
    activated.push(updated)
    events.push(tierEvent("tier.activated", updated))
    notifications.push(
      await tierNotificationRecord(manager, "tier_activated", updated, emailCache)
    )
  }

  // 1. Expire active tiers whose duration elapsed or whose per-auction target
  //    auction is no longer open.
  const activeRows = await exec(manager,
    `SELECT * FROM tier_purchase
      WHERE tier = $1 AND status = 'active' AND deleted_at IS NULL
      ORDER BY id ASC FOR UPDATE`,
    [tier]
  )
  for (const purchase of activeRows) {
    const timeExpired =
      purchase.ends_at !== null &&
      purchase.ends_at !== undefined &&
      new Date(purchase.ends_at).getTime() <= now.getTime()
    const targetClosed =
      purchase.duration_kind === "per_auction" &&
      !(await isPerAuctionTierTargetOpen(manager, purchase, now))
    if (timeExpired || targetClosed) {
      await expirePurchase(purchase)
    }
  }

  // 2. Queued per-auction tiers whose auction already ended can never activate.
  const queuedRows = await exec(manager,
    `SELECT * FROM tier_purchase
      WHERE tier = $1 AND status = 'queued' AND deleted_at IS NULL
      ORDER BY queue_position ASC NULLS LAST, created_at ASC, id ASC FOR UPDATE`,
    [tier]
  )
  for (const purchase of queuedRows) {
    if (
      purchase.duration_kind === "per_auction" &&
      !(await isPerAuctionTierTargetOpen(manager, purchase, now))
    ) {
      await expirePurchase(purchase)
    }
  }
  await compactTierQueue(manager, tier)

  let activeCountRows = await exec(manager,
    `SELECT COUNT(*)::int AS count FROM tier_purchase
      WHERE tier = $1 AND status = 'active' AND deleted_at IS NULL`,
    [tier]
  )
  let activeCount = Number(activeCountRows[0]?.count ?? 0)

  // 3. Promote queued purchases into any free slots first (they paid earlier).
  if (activeCount < cap) {
    const waiting = await exec(manager,
      `SELECT * FROM tier_purchase
        WHERE tier = $1 AND status = 'queued' AND deleted_at IS NULL
        ORDER BY queue_position ASC NULLS LAST, created_at ASC, id ASC FOR UPDATE`,
      [tier]
    )
    for (const purchase of waiting) {
      if (activeCount >= cap) break
      if (
        purchase.duration_kind === "per_auction" &&
        !(await isPerAuctionTierTargetOpen(manager, purchase, now))
      ) {
        await expirePurchase(purchase)
        continue
      }
      await activatePurchase(purchase)
      activeCount += 1
    }
    await compactTierQueue(manager, tier)
  }

  // 4. Paid confirmations: activate when a slot is free, else append to queue
  //    in first-paid order (updated_at is set at payment confirmation).
  const pendingPaid = await exec(manager,
    `SELECT * FROM tier_purchase
      WHERE tier = $1 AND status = 'paid_confirmed' AND deleted_at IS NULL
      ORDER BY updated_at ASC, created_at ASC, id ASC FOR UPDATE`,
    [tier]
  )
  let queuedCountRows = await exec(manager,
    `SELECT COUNT(*)::int AS count FROM tier_purchase
      WHERE tier = $1 AND status = 'queued' AND deleted_at IS NULL`,
    [tier]
  )
  let queueTail = Number(queuedCountRows[0]?.count ?? 0)
  for (const purchase of pendingPaid) {
    if (
      purchase.duration_kind === "per_auction" &&
      !(await isPerAuctionTierTargetOpen(manager, purchase, now))
    ) {
      await expirePurchase(purchase)
      continue
    }
    if (activeCount < cap) {
      await activatePurchase(purchase)
      activeCount += 1
    } else {
      queueTail += 1
      const updatedRows = await exec(manager,
        `UPDATE tier_purchase
            SET status = 'queued', queue_position = $2, updated_at = now()
          WHERE id = $1 RETURNING *`,
        [purchase.id, queueTail]
      )
      const updated = updatedRows[0]
      queued.push(updated)
      notifications.push(
        await tierNotificationRecord(manager, "tier_queued", updated, emailCache)
      )
    }
  }
  await compactTierQueue(manager, tier)

  return { events, notifications, activated, expired, queued }
}

async function findAffectedPerAuctionTiers(
  manager: any,
  auction: { id: string; product_id: string }
): Promise<number[]> {
  const rows = await exec(manager,
    `SELECT DISTINCT tier FROM tier_purchase
      WHERE deleted_at IS NULL
        AND duration_kind = 'per_auction'
        AND status IN ('paid_confirmed','active','queued')
        AND (
          auction_id = $1
          OR (auction_id IS NULL AND product_id = $2)
        )`,
    [auction.id, auction.product_id]
  )
  return rows.map((row: any) => Number(row.tier)).filter((n: number) => Number.isFinite(n))
}

async function reconcileAuctionLinkedTiers(
  manager: any,
  auction: { id: string; product_id: string },
  now: Date
): Promise<{ events: any[]; notifications: NotificationRecord[] }> {
  const events: any[] = []
  const notifications: NotificationRecord[] = []
  const tiers = await findAffectedPerAuctionTiers(manager, auction)
  for (const tier of tiers) {
    const result = await reconcileTier(manager, tier, now)
    events.push(...result.events)
    notifications.push(...result.notifications)
  }
  return { events, notifications }
}

function publicAuctionSummary(row: any, bidCount: number, tier: number | null) {
  const currentPrice = Number(row.current_price ?? row.starting_price)
  return {
    id: row.id,
    product_id: row.product_id,
    seller_id: row.seller_id,
    status: row.status,
    starting_price: Number(row.starting_price),
    current_price: currentPrice,
    bid_count: Number(row.bid_count ?? bidCount ?? 0),
    entry_fee: Number(row.entry_fee),
    ends_at: row.ends_at,
    starts_at: row.starts_at,
    buy_now_price:
      Number(row.bid_count ?? bidCount ?? 0) > 0
        ? null
        : row.buy_now_price === null || row.buy_now_price === undefined
        ? null
        : Number(row.buy_now_price),
    reserve_met: reserveMetFor(row.reserve_price, currentPrice),
    tier,
    tier_badge: tier,
  }
}

function vendorAuctionView(row: any, bidCount: number, currentPrice: number, tier: number | null) {
  return {
    ...row,
    starting_price: Number(row.starting_price),
    reserve_price:
      row.reserve_price === null || row.reserve_price === undefined
        ? null
        : Number(row.reserve_price),
    buy_now_price:
      row.buy_now_price === null || row.buy_now_price === undefined
        ? null
        : Number(row.buy_now_price),
    entry_fee: Number(row.entry_fee),
    custom_increment:
      row.custom_increment === null || row.custom_increment === undefined
        ? null
        : Number(row.custom_increment),
    shipping_fee:
      row.shipping_fee === null || row.shipping_fee === undefined
        ? null
        : Number(row.shipping_fee),
    current_price: currentPrice,
    bid_count: bidCount,
    buy_now_available: bidCount === 0 && row.buy_now_price !== null && row.buy_now_price !== undefined,
    tier,
    tier_badge: tier,
  }
}

class AuctionModuleService extends MedusaService({
  Auction,
  Bid,
  EntryFeePayment,
  TierPurchase,
  PlatformSetting,
  VendorBillingProfile,
  Dispute,
  LedgerEntry,
}) {
  // -------------------------------------------------------------------------
  // Platform settings
  // -------------------------------------------------------------------------

  async getPlatformSettings(): Promise<Record<string, any>> {
    const manager = (this as any).baseRepository_.getFreshManager()
    return await getSettingsMap(manager)
  }

  @InjectTransactionManager()
  async getVendorAuctionSettings(
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ settings: any }> {
    const manager = sharedContext!.transactionManager as any
    const settings = await getSettingsMap(manager)
    const tiers = TIER_VALUES.map((tier) => {
      const prices: Record<string, number> = {}
      for (const durationKind of DURATION_KINDS) {
        prices[durationKind] = toNumberSetting(
          settings,
          `tier.price.${tier}.${durationKind}`
        )
      }
      return {
        tier: Number(tier),
        slot_cap: toNumberSetting(settings, `tier.slot_cap.${tier}`),
        prices,
      }
    })
    return {
      settings: {
        entry_fee: {
          default: toNumberSetting(settings, "entry_fee.default"),
          min: toNumberSetting(settings, "entry_fee.min"),
          max: toNumberSetting(settings, "entry_fee.max"),
        },
        duration: {
          min_days: toNumberSetting(settings, "auction.duration.min_days"),
          max_days: toNumberSetting(settings, "auction.duration.max_days"),
        },
        tiers,
      },
    }
  }

  @InjectTransactionManager()
  async setPlatformSettings(
    input: Record<string, any>,
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<Record<string, any>> {
    const manager = sharedContext!.transactionManager as any
    const updates = input ?? {}
    const current = await getSettingsMap(manager)
    const merged: Record<string, any> = { ...current }

    const allowedKeys = new Set(Object.keys(PLATFORM_SETTING_DEFAULTS))
    const boolKeys = new Set(["vendor.base_listing_free.default"])

    for (const [key, value] of Object.entries(updates)) {
      if (!allowedKeys.has(key)) {
        throw badRequest("unknown_setting", `Unknown platform setting: ${key}`)
      }
      if (boolKeys.has(key)) {
        if (typeof value !== "boolean") {
          throw badRequest("invalid_setting", `${key} must be a boolean`)
        }
      } else {
        if (typeof value !== "number" || !Number.isInteger(value)) {
          throw badRequest("invalid_setting", `${key} must be an integer`)
        }
        if (key.startsWith("tier.price.") && value < 0) {
          throw badRequest("invalid_tier_price", `${key} must be >= 0`)
        }
        if (key.startsWith("tier.slot_cap.") && value < 0) {
          throw badRequest("invalid_tier_slot_cap", `${key} must be >= 0`)
        }
        if (key === "dispute.refund_days" && value < 0) {
          throw badRequest("invalid_setting", `${key} must be >= 0`)
        }
      }
      merged[key] = value
    }

    const feeMin = toNumberSetting(merged, "entry_fee.min")
    const feeDefault = toNumberSetting(merged, "entry_fee.default")
    const feeMax = toNumberSetting(merged, "entry_fee.max")
    if (feeMin < 0 || feeDefault < 0 || feeMax < 0) {
      throw badRequest("entry_fee_out_of_bounds", "Entry fee settings must be >= 0")
    }
    if (feeMin > feeDefault || feeDefault > feeMax || feeMin > feeMax) {
      throw badRequest(
        "entry_fee_out_of_bounds",
        "entry_fee.min must be <= entry_fee.default <= entry_fee.max"
      )
    }

    const minDays = toNumberSetting(merged, "auction.duration.min_days")
    const maxDays = toNumberSetting(merged, "auction.duration.max_days")
    if (minDays < 1 || maxDays < minDays) {
      throw badRequest(
        "duration_out_of_bounds",
        "auction.duration.min_days must be >= 1 and <= max_days"
      )
    }

    for (const key of Object.keys(PLATFORM_SETTING_DEFAULTS)) {
      if (key.startsWith("tier.price.")) {
        if (toNumberSetting(merged, key) < 0) {
          throw badRequest("invalid_tier_price", `${key} must be >= 0`)
        }
      }
      if (key.startsWith("tier.slot_cap.")) {
        if (toNumberSetting(merged, key) < 0) {
          throw badRequest("invalid_tier_slot_cap", `${key} must be >= 0`)
        }
      }
    }

    for (const key of Object.keys(updates)) {
      const value = merged[key]
      const existing = await exec(manager,
        `SELECT id FROM platform_setting WHERE key = $1 AND deleted_at IS NULL`,
        [key]
      )
      if (existing.length) {
        await exec(manager,
          `UPDATE platform_setting SET value = $2::jsonb, updated_at = now() WHERE id = $1`,
          [existing[0].id, JSON.stringify(value)]
        )
      } else {
        await exec(manager,
          `INSERT INTO platform_setting (id, key, value) VALUES ($1, $2, $3::jsonb)`,
          [makeId("pset"), key, JSON.stringify(value)]
        )
      }
    }

    return merged
  }

  @InjectTransactionManager()
  async upsertVendorBillingProfile(
    input: { seller_id: string; base_listing_free: boolean },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ billing_profile: any }> {
    const manager = sharedContext!.transactionManager as any
    if (!isNonEmptyString(input.seller_id)) {
      throw badRequest("seller_id_required", "seller_id is required")
    }
    if (typeof input.base_listing_free !== "boolean") {
      throw badRequest("invalid_base_listing_free", "base_listing_free must be a boolean")
    }
    const sellerRows = await exec(manager,
      `SELECT id FROM seller WHERE id = $1 AND deleted_at IS NULL`,
      [input.seller_id]
    )
    if (!sellerRows.length) {
      throw notFound("seller_not_found", "Seller not found")
    }

    const existing = await exec(manager,
      `SELECT * FROM vendor_billing_profile
        WHERE seller_id = $1 AND deleted_at IS NULL FOR UPDATE`,
      [input.seller_id]
    )
    let profile: any
    if (existing.length) {
      const updated = await exec(manager,
        `UPDATE vendor_billing_profile
            SET base_listing_free = $2, updated_at = now()
          WHERE id = $1 RETURNING *`,
        [existing[0].id, input.base_listing_free]
      )
      profile = updated[0]
    } else {
      const inserted = await exec(manager,
        `INSERT INTO vendor_billing_profile (id, seller_id, base_listing_free)
         VALUES ($1, $2, $3) RETURNING *`,
        [makeId("vbp"), input.seller_id, input.base_listing_free]
      )
      profile = inserted[0]
    }

    const pivot = await exec(manager,
      `SELECT id FROM seller_seller_auction_vendor_billing_profile
        WHERE seller_id = $1 AND vendor_billing_profile_id = $2 AND deleted_at IS NULL`,
      [input.seller_id, profile.id]
    )
    if (!pivot.length) {
      await insertPivot(
        manager,
        "seller_seller_auction_vendor_billing_profile",
        "seller_id",
        input.seller_id,
        "vendor_billing_profile_id",
        profile.id
      )
    }
    return { billing_profile: profile }
  }

  // -------------------------------------------------------------------------
  // Vendor auctions
  // -------------------------------------------------------------------------

  @InjectTransactionManager()
  async createAuction(
    input: {
      seller_id: string
      product_id: string
      starting_price: any
      reserve_price?: any
      buy_now_price?: any
      increment_mode?: any
      custom_increment?: any
      entry_fee?: any
      starts_at?: any
      duration_days?: any
      anti_sniping_enabled?: any
      payment_arrangement?: any
      shipping_fee?: any
    },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ auction: any }> {
    const manager = sharedContext!.transactionManager as any
    const now = new Date()

    if (!isNonEmptyString(input.product_id)) {
      throw badRequest("product_id_required", "product_id is required")
    }
    const productId = input.product_id.trim()

    const startingPrice = validateInteger(
      input.starting_price,
      "invalid_starting_price",
      "starting_price",
      { min: 1 }
    )

    let reservePrice: number | null = null
    if (input.reserve_price !== undefined && input.reserve_price !== null) {
      reservePrice = validateInteger(
        input.reserve_price,
        "invalid_reserve_price",
        "reserve_price",
        { min: startingPrice }
      )
    }

    let buyNowPrice: number | null = null
    if (input.buy_now_price !== undefined && input.buy_now_price !== null) {
      buyNowPrice = validateInteger(
        input.buy_now_price,
        "invalid_buy_now_price",
        "buy_now_price",
        { min: startingPrice }
      )
      if (reservePrice !== null && buyNowPrice < reservePrice) {
        throw badRequest(
          "invalid_buy_now_price",
          "buy_now_price must be >= reserve_price"
        )
      }
    }

    const incrementMode =
      input.increment_mode === undefined || input.increment_mode === null
        ? "tiered"
        : validateEnumValue(
            input.increment_mode,
            INCREMENT_MODES,
            "invalid_increment_mode",
            "increment_mode"
          )

    let customIncrement: number | null = null
    if (incrementMode === "custom") {
      customIncrement = validateInteger(
        input.custom_increment,
        "invalid_custom_increment",
        "custom_increment",
        { min: 1 }
      )
    } else if (input.custom_increment !== undefined && input.custom_increment !== null) {
      throw badRequest(
        "invalid_custom_increment",
        "custom_increment is only allowed when increment_mode is custom"
      )
    }

    let antiSnipingEnabled = true
    if (input.anti_sniping_enabled !== undefined && input.anti_sniping_enabled !== null) {
      if (typeof input.anti_sniping_enabled !== "boolean") {
        throw badRequest("invalid_anti_sniping_enabled", "anti_sniping_enabled must be a boolean")
      }
      antiSnipingEnabled = input.anti_sniping_enabled
    }

    const paymentArrangement = validateEnumValue(
      input.payment_arrangement,
      PAYMENT_ARRANGEMENTS,
      "invalid_payment_arrangement",
      "payment_arrangement"
    )

    let shippingFee: number | null = null
    if (input.shipping_fee !== undefined && input.shipping_fee !== null) {
      shippingFee = validateInteger(
        input.shipping_fee,
        "invalid_shipping_fee",
        "shipping_fee",
        { min: 0 }
      )
    }

    const settings = await getSettingsMap(manager)
    const durationDays = validateInteger(
      input.duration_days,
      "invalid_duration",
      "duration_days",
      { min: 1 }
    )
    const minDays = toNumberSetting(settings, "auction.duration.min_days")
    const maxDays = toNumberSetting(settings, "auction.duration.max_days")
    if (durationDays < minDays || durationDays > maxDays) {
      throw badRequest(
        "duration_out_of_bounds",
        `duration_days must be between ${minDays} and ${maxDays}`
      )
    }

    const feeMin = toNumberSetting(settings, "entry_fee.min")
    const feeDefault = toNumberSetting(settings, "entry_fee.default")
    const feeMax = toNumberSetting(settings, "entry_fee.max")
    let entryFee: number
    if (input.entry_fee === undefined || input.entry_fee === null) {
      entryFee = feeDefault
    } else {
      if (typeof input.entry_fee !== "number" || !Number.isInteger(input.entry_fee)) {
        throw badRequest("entry_fee_out_of_bounds", "entry_fee must be an integer")
      }
      entryFee = input.entry_fee
    }
    if (entryFee < feeMin || entryFee > feeMax) {
      throw badRequest(
        "entry_fee_out_of_bounds",
        `entry_fee must be between ${feeMin} and ${feeMax}`
      )
    }

    let startsAt = now
    if (input.starts_at !== undefined && input.starts_at !== null && input.starts_at !== "") {
      const parsed = parseOptionalDate(input.starts_at, "starts_at")
      if (parsed) startsAt = parsed
    }
    const status =
      startsAt.getTime() > now.getTime()
        ? AuctionStatus.SCHEDULED
        : AuctionStatus.LIVE
    const endsAt = new Date(startsAt.getTime() + durationDays * DAY_MS)
    if (endsAt.getTime() <= now.getTime()) {
      throw badRequest(
        "invalid_starts_at",
        "Auction end time computed from starts_at + duration_days must be in the future"
      )
    }

    // Product must be owned by this seller (404 to avoid leaking others' resources)
    const productLink = await exec(manager,
      `SELECT id FROM seller_seller_product_product
        WHERE seller_id = $1 AND product_id = $2 AND deleted_at IS NULL
        LIMIT 1`,
      [input.seller_id, productId]
    )
    if (!productLink.length) {
      throw notFound("product_not_found", "Product not found")
    }

    const blocking = NON_ENDED_BLOCKING_AUCTION_STATUSES
      .map((s) => `'${s}'`)
      .join(",")
    const existing = await exec(manager,
      `SELECT id FROM auction
        WHERE product_id = $1 AND deleted_at IS NULL
          AND status IN (${blocking})
          AND (status IN ('draft','scheduled','winner_pending','winner_confirmed') OR ends_at > $2)
        LIMIT 1`,
      [productId, now]
    )
    if (existing.length) {
      throw conflict(
        "auction_already_exists",
        "Product already has a non-ended auction"
      )
    }

    const inserted = await exec(manager,
      `INSERT INTO auction (
         id, product_id, seller_id, status, starting_price, reserve_price,
         buy_now_price, increment_mode, custom_increment, entry_fee,
         starts_at, ends_at, original_ends_at, extension_seconds_used,
         anti_sniping_enabled, payment_arrangement, shipping_fee
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12,0,$13,$14,$15
       ) RETURNING *`,
      [
        makeId("auc"),
        productId,
        input.seller_id,
        status,
        startingPrice,
        reservePrice,
        buyNowPrice,
        incrementMode,
        customIncrement,
        entryFee,
        startsAt,
        endsAt,
        antiSnipingEnabled,
        paymentArrangement,
        shippingFee,
      ]
    )
    const auction = inserted[0]

    await insertPivot(
      manager,
      "seller_seller_auction_auction",
      "seller_id",
      input.seller_id,
      "auction_id",
      auction.id
    )
    await insertPivot(
      manager,
      "product_product_auction_auction",
      "product_id",
      productId,
      "auction_id",
      auction.id
    )

    return { auction }
  }

  @InjectTransactionManager()
  async listVendorAuctions(
    input: {
      seller_id: string
      status?: string
      limit?: any
      offset?: any
    },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ auctions: any[]; count: number; limit: number; offset: number }> {
    const manager = sharedContext!.transactionManager as any
    const { limit, offset } = parsePagination({
      limit: input.limit,
      offset: input.offset,
    })
    const params: any[] = [input.seller_id]
    let statusClause = ""
    if (input.status !== undefined && input.status !== "") {
      const status = validateEnumValue(
        input.status,
        AUCTION_STATUSES,
        "invalid_status",
        "status"
      )
      params.push(status)
      statusClause = ` AND a.status = $${params.length}`
    }
    const now = new Date()
    const countRows = await exec(manager,
      `SELECT COUNT(*)::int AS count FROM auction a
        WHERE a.seller_id = $1 AND a.deleted_at IS NULL${statusClause}`,
      params
    )
    const rows = await exec(manager,
      `SELECT a.*,
              COALESCE(bs.max_amount, a.starting_price) AS current_price,
              COALESCE(bs.bid_count, 0) AS bid_count
         FROM auction a
         LEFT JOIN LATERAL (
           SELECT MAX(b.amount) AS max_amount, COUNT(*)::int AS bid_count
             FROM bid b
            WHERE b.auction_id = a.id AND b.deleted_at IS NULL
         ) bs ON true
        WHERE a.seller_id = $1 AND a.deleted_at IS NULL${statusClause}
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    )
    const auctions: any[] = []
    for (const row of rows) {
      const tier = await getActiveTier(manager, row, now)
      auctions.push(
        vendorAuctionView(
          row,
          Number(row.bid_count ?? 0),
          Number(row.current_price ?? row.starting_price),
          tier
        )
      )
    }
    return {
      auctions,
      count: Number(countRows[0]?.count ?? 0),
      limit,
      offset,
    }
  }

  @InjectTransactionManager()
  async getVendorAuction(
    input: { seller_id: string; auction_id: string },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ auction: any }> {
    const manager = sharedContext!.transactionManager as any
    const now = new Date()
    const rows = await exec(manager,
      `SELECT * FROM auction
        WHERE id = $1 AND seller_id = $2 AND deleted_at IS NULL`,
      [input.auction_id, input.seller_id]
    )
    if (!rows.length) {
      throw notFound("auction_not_found", "Auction not found")
    }
    const row = rows[0]
    const bidRows = await getBidRows(manager, row.id)
    const stats = summarizeBids(bidRows)
    const currentPrice =
      stats.currentPrice === null ? Number(row.starting_price) : stats.currentPrice
    const tier = await getActiveTier(manager, row, now)
    const view = vendorAuctionView(row, stats.bidCount, currentPrice, tier)
    const ended = auctionIsEnded(row, now)
    let winnerContact: any = null
    if (ended && row.winner_customer_id) {
      winnerContact = await loadCustomerContact(manager, row.winner_customer_id)
    }
    view.bids = anonymizedBidHistory(bidRows)
    view.min_next_bid = minNextBidFor(row, currentPrice, stats.bidCount)
    view.increment = incrementFor(row, currentPrice)
    view.winner_contact = winnerContact
    return { auction: view }
  }

  @InjectTransactionManager()
  async cancelAuction(
    input: {
      auction_id: string
      actor_type: "vendor" | "admin"
      actor_id: string
      seller_id?: string
    },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<any> {
    const manager = sharedContext!.transactionManager as any
    const now = new Date()
    let rows: any[]
    if (input.actor_type === "vendor") {
      if (!isNonEmptyString(input.seller_id)) {
        throw notFound("auction_not_found", "Auction not found")
      }
      rows = await exec(manager,
        `SELECT * FROM auction
          WHERE id = $1 AND seller_id = $2 AND deleted_at IS NULL FOR UPDATE`,
        [input.auction_id, input.seller_id]
      )
    } else {
      rows = await exec(manager,
        `SELECT * FROM auction WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [input.auction_id]
      )
    }
    if (!rows.length) {
      throw notFound("auction_not_found", "Auction not found")
    }
    const auction = rows[0]

    if (auction.status === AuctionStatus.CANCELLED) {
      throw badRequest("auction_not_cancellable", "Auction is already cancelled")
    }
    if (input.actor_type === "vendor") {
      if (!AUCTION_CANCELLABLE_STATUSES.includes(auction.status as any)) {
        throw badRequest("auction_not_cancellable", "Auction cannot be cancelled now")
      }
      if (
        auction.status === AuctionStatus.LIVE &&
        new Date(auction.ends_at).getTime() <= now.getTime()
      ) {
        throw badRequest("auction_not_cancellable", "Auction has already ended")
      }
    }

    const payments = await exec(manager,
      `SELECT * FROM entry_fee_payment
        WHERE auction_id = $1 AND deleted_at IS NULL
          AND status IN ('pending_confirmation','confirmed')
        ORDER BY created_at ASC
        FOR UPDATE`,
      [auction.id]
    )

    const refundedEntryFees: any[] = []
    const ledgerEntries: any[] = []
    let refundedTotal = 0
    for (const payment of payments) {
      const updated = await exec(manager,
        `UPDATE entry_fee_payment
            SET status = 'refunded', refund_reason = 'auction_cancelled', updated_at = now()
          WHERE id = $1 RETURNING *`,
        [payment.id]
      )
      const refundedPayment = updated[0]
      refundedEntryFees.push(refundedPayment)
      const ledger = await appendLedger(manager, {
        type: LedgerEntryType.REFUND,
        amount: Number(refundedPayment.amount),
        vat_amount: Number(refundedPayment.vat_amount),
        status: LedgerEntryStatus.REFUNDED,
        actor_type: LedgerActorType.CUSTOMER,
        actor_id: refundedPayment.customer_id,
        source_type: LedgerSourceType.ENTRY_FEE_PAYMENT,
        source_id: refundedPayment.id,
        transfer_reference: refundedPayment.transfer_reference,
        note: "auction_cancelled",
      })
      ledgerEntries.push(ledger)
      refundedTotal += Number(refundedPayment.amount)
    }

    const updatedAuction = await exec(manager,
      `UPDATE auction SET status = 'cancelled', updated_at = now()
        WHERE id = $1 RETURNING *`,
      [auction.id]
    )

    const tierResult = await reconcileAuctionLinkedTiers(manager, auction, now)

    return {
      auction: updatedAuction[0],
      refunded_entry_fees: refundedEntryFees,
      ledger_entries: ledgerEntries,
      refunded_count: refundedEntryFees.length,
      refunded_total: refundedTotal,
      seller_id: auction.seller_id,
      tier_events: tierResult.events,
      tier_notifications: tierResult.notifications,
    }
  }

  @InjectTransactionManager()
  async confirmReceipt(
    input: { seller_id: string; auction_id: string },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ auction: any }> {
    const manager = sharedContext!.transactionManager as any
    const rows = await exec(manager,
      `SELECT * FROM auction
        WHERE id = $1 AND seller_id = $2 AND deleted_at IS NULL FOR UPDATE`,
      [input.auction_id, input.seller_id]
    )
    if (!rows.length) {
      throw notFound("auction_not_found", "Auction not found")
    }
    const auction = rows[0]
    if (auction.status !== AuctionStatus.WINNER_PENDING) {
      throw badRequest(
        "invalid_auction_status",
        "Auction must be in winner_pending status to confirm receipt"
      )
    }

    // If the original winner missed the 48h window, the vendor is confirming
    // the second-chance runner-up; promote them to the effective winner.
    let winnerCustomerId = auction.winner_customer_id
    let winnerBidId = auction.winner_bid_id
    if (auction.second_chance_customer_id) {
      winnerCustomerId = auction.second_chance_customer_id
      const bidRows = await exec(manager,
        `SELECT id FROM bid
          WHERE auction_id = $1 AND customer_id = $2 AND deleted_at IS NULL
          ORDER BY amount DESC, created_at ASC, id ASC LIMIT 1`,
        [auction.id, winnerCustomerId]
      )
      winnerBidId = bidRows[0]?.id ?? winnerBidId
    }
    const updated = await exec(manager,
      `UPDATE auction
          SET status = 'winner_confirmed',
              winner_customer_id = $2,
              winner_bid_id = $3,
              second_chance_customer_id = NULL,
              second_chance_expires_at = NULL,
              updated_at = now()
        WHERE id = $1 RETURNING *`,
      [input.auction_id, winnerCustomerId, winnerBidId]
    )
    return { auction: updated[0] }
  }

  @InjectTransactionManager()
  async markShipped(
    input: { seller_id: string; auction_id: string },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ auction: any }> {
    const manager = sharedContext!.transactionManager as any
    const rows = await exec(manager,
      `SELECT * FROM auction
        WHERE id = $1 AND seller_id = $2 AND deleted_at IS NULL FOR UPDATE`,
      [input.auction_id, input.seller_id]
    )
    if (!rows.length) {
      throw notFound("auction_not_found", "Auction not found")
    }
    if (rows[0].status !== AuctionStatus.WINNER_CONFIRMED) {
      throw badRequest(
        "invalid_auction_status",
        "Auction must be in winner_confirmed status to mark shipped"
      )
    }
    const updated = await exec(manager,
      `UPDATE auction
          SET status = 'shipped', shipped_at = now(), updated_at = now()
        WHERE id = $1 RETURNING *`,
      [input.auction_id]
    )
    return { auction: updated[0] }
  }

  @InjectTransactionManager()
  async buyerConfirmReceipt(
    input: { auction_id: string; customer_id: string },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ auction: any }> {
    const manager = sharedContext!.transactionManager as any
    const auction = await lockAuction(manager, input.auction_id)
    if (!auction) {
      throw notFound("auction_not_found", "Auction not found")
    }
    const winnerCustomerId = effectiveWinnerCustomerId(auction)
    if (!winnerCustomerId || winnerCustomerId !== input.customer_id) {
      throw forbidden("not_winner", "Only the auction winner can confirm receipt")
    }
    if (auction.status === AuctionStatus.COMPLETED) {
      return { auction }
    }
    if (
      auction.status !== AuctionStatus.WINNER_CONFIRMED &&
      auction.status !== AuctionStatus.SHIPPED
    ) {
      throw badRequest(
        "invalid_auction_status",
        "Auction must be winner_confirmed or shipped to confirm receipt"
      )
    }
    const updated = await exec(manager,
      `UPDATE auction SET status = 'completed', updated_at = now()
        WHERE id = $1 RETURNING *`,
      [input.auction_id]
    )
    return { auction: updated[0] }
  }

  // -------------------------------------------------------------------------
  // Store auctions
  // -------------------------------------------------------------------------

  @InjectTransactionManager()
  async listStoreAuctions(
    input: { limit?: any; offset?: any },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ auctions: any[]; count: number; limit: number; offset: number }> {
    const manager = sharedContext!.transactionManager as any
    const { limit, offset } = parsePagination({
      limit: input.limit,
      offset: input.offset,
    })
    const now = new Date()
    const countRows = await exec(manager,
      `SELECT COUNT(*)::int AS count FROM auction
        WHERE deleted_at IS NULL AND status IN ('live','scheduled')`
    )
    const rows = await exec(manager,
      `SELECT a.id, a.product_id, a.seller_id, a.status, a.starting_price,
              a.reserve_price, a.entry_fee, a.starts_at, a.ends_at, a.buy_now_price,
              COALESCE(bs.max_amount, a.starting_price) AS current_price,
              COALESCE(bs.bid_count, 0) AS bid_count,
              t.tier AS tier
         FROM auction a
         LEFT JOIN LATERAL (
           SELECT MAX(b.amount) AS max_amount, COUNT(*)::int AS bid_count
             FROM bid b
            WHERE b.auction_id = a.id AND b.deleted_at IS NULL
         ) bs ON true
         LEFT JOIN LATERAL (
           SELECT tp.tier
             FROM tier_purchase tp
            WHERE tp.deleted_at IS NULL
              AND tp.status = 'active'
              AND (tp.starts_at IS NULL OR tp.starts_at <= $1)
              AND (tp.ends_at IS NULL OR tp.ends_at > $1)
              AND (
                tp.auction_id = a.id
                OR (tp.auction_id IS NULL AND tp.product_id = a.product_id)
              )
            ORDER BY tp.tier ASC, tp.created_at ASC
            LIMIT 1
         ) t ON true
        WHERE a.deleted_at IS NULL AND a.status IN ('live','scheduled')
        ORDER BY t.tier ASC NULLS LAST, a.ends_at ASC, a.id ASC
        LIMIT $2 OFFSET $3`,
      [now, limit, offset]
    )
    const auctions = rows.map((row: any) =>
      publicAuctionSummary(
        row,
        Number(row.bid_count ?? 0),
        row.tier === null || row.tier === undefined ? null : Number(row.tier)
      )
    )
    return {
      auctions,
      count: Number(countRows[0]?.count ?? 0),
      limit,
      offset,
    }
  }

  @InjectTransactionManager()
  async getStoreAuctionDetail(
    input: { auction_id: string; customer_id?: string },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ auction: any }> {
    const manager = sharedContext!.transactionManager as any
    const now = new Date()
    const rows = await exec(manager,
      `SELECT * FROM auction WHERE id = $1 AND deleted_at IS NULL`,
      [input.auction_id]
    )
    if (!rows.length) {
      throw notFound("auction_not_found", "Auction not found")
    }
    const row = rows[0]
    const bidRows = await getBidRows(manager, row.id)
    const stats = summarizeBids(bidRows)
    const currentPrice =
      stats.currentPrice === null ? Number(row.starting_price) : stats.currentPrice
    const tier = await getActiveTier(manager, row, now)
    const bids = anonymizedBidHistory(bidRows)

    const detail: any = {
      id: row.id,
      product_id: row.product_id,
      seller_id: row.seller_id,
      status: row.status,
      starting_price: Number(row.starting_price),
      current_price: currentPrice,
      bid_count: stats.bidCount,
      entry_fee: Number(row.entry_fee),
      starts_at: row.starts_at,
      ends_at: row.ends_at,
      original_ends_at: row.original_ends_at,
      extension_seconds_used: Number(row.extension_seconds_used ?? 0),
      anti_sniping_enabled: Boolean(row.anti_sniping_enabled),
      buy_now_price:
        stats.bidCount > 0 || row.buy_now_price === null || row.buy_now_price === undefined
          ? null
          : Number(row.buy_now_price),
      increment_mode: row.increment_mode,
      increment: incrementFor(row, currentPrice),
      min_next_bid: minNextBidFor(row, currentPrice, stats.bidCount),
      payment_arrangement: row.payment_arrangement,
      shipping_fee:
        row.shipping_fee === null || row.shipping_fee === undefined
          ? null
          : Number(row.shipping_fee),
      tier,
      tier_badge: tier,
      reserve_met: reserveMetFor(row.reserve_price, currentPrice),
      created_at: row.created_at,
      bids,
    }

    if (input.customer_id) {
      const payment = await exec(manager,
        `SELECT status FROM entry_fee_payment
          WHERE auction_id = $1 AND customer_id = $2 AND deleted_at IS NULL
          ORDER BY created_at ASC LIMIT 1`,
        [row.id, input.customer_id]
      )
      detail.my_entry_fee_status = payment[0]?.status ?? null
    }

    return { auction: detail }
  }

  @InjectTransactionManager()
  async requestEntryFee(
    input: {
      auction_id: string
      customer_id: string
      transfer_reference: any
    },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ entry_fee_payment: any; ledger_entry: any | null; created: boolean }> {
    const manager = sharedContext!.transactionManager as any
    if (!isNonEmptyString(input.transfer_reference)) {
      throw badRequest(
        "transfer_reference_required",
        "transfer_reference is required"
      )
    }
    const auction = await lockAuction(manager, input.auction_id)
    if (!auction) {
      throw notFound("auction_not_found", "Auction not found")
    }
    if (!isEntryFeeRequestableStatus(auction.status)) {
      throw badRequest(
        "auction_not_live",
        "Entry fee can only be requested for live or scheduled auctions"
      )
    }

    const existing = await exec(manager,
      `SELECT * FROM entry_fee_payment
        WHERE auction_id = $1 AND customer_id = $2 AND deleted_at IS NULL
        ORDER BY created_at ASC LIMIT 1`,
      [auction.id, input.customer_id]
    )
    if (existing.length) {
      return {
        entry_fee_payment: existing[0],
        ledger_entry: null,
        created: false,
      }
    }

    const amount = Number(auction.entry_fee)
    const vatAmount = computeVat(amount)
    const inserted = await exec(manager,
      `INSERT INTO entry_fee_payment (
         id, auction_id, customer_id, amount, vat_amount, status, transfer_reference
       ) VALUES ($1,$2,$3,$4,$5,'pending_confirmation',$6)
       RETURNING *`,
      [
        makeId("efp"),
        auction.id,
        input.customer_id,
        amount,
        vatAmount,
        input.transfer_reference.trim(),
      ]
    )
    const payment = inserted[0]

    await insertPivot(
      manager,
      "customer_customer_auction_entry_fee_payment",
      "customer_id",
      input.customer_id,
      "entry_fee_payment_id",
      payment.id
    )

    const ledger = await appendLedger(manager, {
      type: LedgerEntryType.ENTRY_FEE,
      amount,
      vat_amount: vatAmount,
      status: LedgerEntryStatus.PENDING,
      actor_type: LedgerActorType.CUSTOMER,
      actor_id: input.customer_id,
      source_type: LedgerSourceType.ENTRY_FEE_PAYMENT,
      source_id: payment.id,
      transfer_reference: payment.transfer_reference,
      note: null,
    })

    return { entry_fee_payment: payment, ledger_entry: ledger, created: true }
  }

  @InjectTransactionManager()
  async placeBid(
    input: {
      auction_id: string
      customer_id: string
      amount: any
      idempotency_key: any
    },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<any> {
    const manager = sharedContext!.transactionManager as any
    if (!isNonEmptyString(input.idempotency_key)) {
      throw badRequest("idempotency_key_required", "idempotency_key is required")
    }
    if (typeof input.amount !== "number" || !Number.isInteger(input.amount)) {
      throw badRequest("invalid_amount", "amount must be an integer")
    }
    const idempotencyKey = input.idempotency_key.trim()
    const now = new Date()

    const auction = await lockAuction(manager, input.auction_id)
    if (!auction) {
      throw notFound("auction_not_found", "Auction not found")
    }

    const existingKey = await exec(manager,
      `SELECT * FROM bid WHERE idempotency_key = $1 AND deleted_at IS NULL LIMIT 1`,
      [idempotencyKey]
    )
    if (existingKey.length) {
      const existingBid = existingKey[0]
      if (
        existingBid.auction_id !== input.auction_id ||
        existingBid.customer_id !== input.customer_id
      ) {
        throw conflict(
          "idempotency_key_conflict",
          "Idempotency key was already used for a different bid"
        )
      }
      const bidRows = await getBidRows(manager, auction.id)
      const stats = summarizeBids(bidRows)
      return {
        bid: existingBid,
        current_price:
          stats.currentPrice === null
            ? Number(auction.starting_price)
            : stats.currentPrice,
        ends_at: auction.ends_at,
        bid_count: stats.bidCount,
        extended: false,
        idempotent: true,
        auction_id: auction.id,
        customer_id: input.customer_id,
        seller_id: auction.seller_id,
        product_id: auction.product_id,
        previous_highest_bidder_id: null,
      }
    }

    if (await isCustomerOwnListing(manager, auction, input.customer_id)) {
      throw forbidden("own_listing", "Seller cannot bid on their own listing")
    }

    if (!isOpenForBids(auction, now)) {
      throw badRequest("auction_not_live", "Auction is not live")
    }

    const settings = await getSettingsMap(manager)
    const suspensionThreshold = toNumberSetting(settings, "bidder.suspension_threshold")
    if (suspensionThreshold > 0) {
      const nonPayRows = await exec(manager,
        `SELECT COUNT(*)::int AS count FROM auction
          WHERE non_payer_customer_id = $1 AND deleted_at IS NULL`,
        [input.customer_id]
      )
      if (Number(nonPayRows[0]?.count ?? 0) >= suspensionThreshold) {
        throw forbidden(
          "bidder_suspended",
          "Bidder is suspended due to repeated non-payment"
        )
      }
    }

    const feeStatuses = ENTRY_FEE_BIDDING_STATUSES.map((s) => `'${s}'`).join(",")
    const confirmedFee = await exec(manager,
      `SELECT id FROM entry_fee_payment
        WHERE auction_id = $1 AND customer_id = $2
          AND status IN (${feeStatuses}) AND deleted_at IS NULL
        LIMIT 1`,
      [auction.id, input.customer_id]
    )
    if (!confirmedFee.length) {
      throw paymentRequired(
        "entry_fee_required",
        "A confirmed entry fee is required before bidding"
      )
    }

    const bidRows = await getBidRows(manager, auction.id)
    const stats = summarizeBids(bidRows)
    const previousHighestBidderId =
      stats.highestBid && stats.highestBid.customer_id !== input.customer_id
        ? stats.highestBid.customer_id
        : null
    const currentPrice =
      stats.currentPrice === null
        ? Number(auction.starting_price)
        : stats.currentPrice
    const minNext = minNextBidFor(auction, currentPrice, stats.bidCount)
    if (input.amount < minNext) {
      throw badRequest(
        "bid_too_low",
        `Bid must be at least ${minNext}`
      )
    }

    const insertedBid = await exec(manager,
      `INSERT INTO bid (id, auction_id, customer_id, amount, idempotency_key)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [
        makeId("bid"),
        auction.id,
        input.customer_id,
        input.amount,
        idempotencyKey,
      ]
    )
    const bid = insertedBid[0]
    await insertPivot(
      manager,
      "customer_customer_auction_bid",
      "customer_id",
      input.customer_id,
      "bid_id",
      bid.id
    )

    let endsAt = new Date(auction.ends_at)
    const previousEndsAt = new Date(auction.ends_at)
    let extended = false
    let extensionSecondsUsed = Number(auction.extension_seconds_used ?? 0)

    if (auction.anti_sniping_enabled) {
      const endsMs = endsAt.getTime()
      const originalEndsMs = new Date(auction.original_ends_at).getTime()
      if (now.getTime() >= endsMs - ANTI_SNIPE_WINDOW_MS && now.getTime() < endsMs) {
        const usedMs = extensionSecondsUsed * 1000
        const remainingBudgetMs = Math.max(0, ANTI_SNIPE_MAX_MS - usedMs)
        const capMs = originalEndsMs + ANTI_SNIPE_MAX_MS
        const targetMs = Math.min(
          endsMs + ANTI_SNIPE_EXTENSION_MS,
          capMs,
          endsMs + remainingBudgetMs
        )
        if (targetMs > endsMs) {
          const deltaMs = targetMs - endsMs
          const deltaSeconds = Math.round(deltaMs / 1000)
          extensionSecondsUsed += deltaSeconds
          endsAt = new Date(targetMs)
          extended = true
          await exec(manager,
            `UPDATE auction
                SET ends_at = $2, extension_seconds_used = $3, updated_at = now()
              WHERE id = $1`,
            [auction.id, endsAt, extensionSecondsUsed]
          )
        }
      }
    }

    return {
      bid,
      current_price: input.amount,
      ends_at: endsAt,
      bid_count: stats.bidCount + 1,
      extended,
      previous_ends_at: previousEndsAt,
      new_ends_at: endsAt,
      extension_seconds_used: extensionSecondsUsed,
      auction_id: auction.id,
      customer_id: input.customer_id,
      seller_id: auction.seller_id,
      product_id: auction.product_id,
      previous_highest_bidder_id: previousHighestBidderId,
      idempotent: false,
    }
  }

  @InjectTransactionManager()
  async buyNow(
    input: { auction_id: string; customer_id: string },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<any> {
    const manager = sharedContext!.transactionManager as any
    const now = new Date()
    const auction = await lockAuction(manager, input.auction_id)
    if (!auction) {
      throw notFound("auction_not_found", "Auction not found")
    }

    if (await isCustomerOwnListing(manager, auction, input.customer_id)) {
      throw forbidden("own_listing", "Seller cannot buy their own listing")
    }

    if (!isOpenForBids(auction, now)) {
      throw badRequest("auction_not_live", "Auction is not live")
    }

    const settings = await getSettingsMap(manager)
    const suspensionThreshold = toNumberSetting(settings, "bidder.suspension_threshold")
    if (suspensionThreshold > 0) {
      const nonPayRows = await exec(manager,
        `SELECT COUNT(*)::int AS count FROM auction
          WHERE non_payer_customer_id = $1 AND deleted_at IS NULL`,
        [input.customer_id]
      )
      if (Number(nonPayRows[0]?.count ?? 0) >= suspensionThreshold) {
        throw forbidden(
          "bidder_suspended",
          "Bidder is suspended due to repeated non-payment"
        )
      }
    }

    const feeStatuses = ENTRY_FEE_BIDDING_STATUSES.map((s) => `'${s}'`).join(",")
    const confirmedFee = await exec(manager,
      `SELECT id FROM entry_fee_payment
        WHERE auction_id = $1 AND customer_id = $2
          AND status IN (${feeStatuses}) AND deleted_at IS NULL
        LIMIT 1`,
      [auction.id, input.customer_id]
    )
    if (!confirmedFee.length) {
      throw paymentRequired(
        "entry_fee_required",
        "A confirmed entry fee is required before buying now"
      )
    }

    const bidRows = await getBidRows(manager, auction.id)
    if (bidRows.length > 0) {
      throw conflict("buy_now_unavailable", "Buy Now is unavailable after the first bid")
    }
    if (auction.buy_now_price === null || auction.buy_now_price === undefined) {
      throw conflict("buy_now_unavailable", "Buy Now is not available for this auction")
    }

    const price = Number(auction.buy_now_price)
    const insertedBid = await exec(manager,
      `INSERT INTO bid (id, auction_id, customer_id, amount, idempotency_key)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [
        makeId("bid"),
        auction.id,
        input.customer_id,
        price,
        `buynow_${auction.id}_${ulid()}`,
      ]
    )
    const bid = insertedBid[0]
    await insertPivot(
      manager,
      "customer_customer_auction_bid",
      "customer_id",
      input.customer_id,
      "bid_id",
      bid.id
    )

    const updated = await exec(manager,
      `UPDATE auction
          SET status = 'winner_pending',
              winner_customer_id = $2,
              winner_bid_id = $3,
              winner_deadline_at = $4,
              updated_at = now()
        WHERE id = $1 RETURNING *`,
      [
        auction.id,
        input.customer_id,
        bid.id,
        new Date(now.getTime() + WINNER_WINDOW_MS),
      ]
    )
    const updatedAuction = updated[0]
    const tier = await getActiveTier(manager, updatedAuction, now)
    const summary = {
      id: updatedAuction.id,
      product_id: updatedAuction.product_id,
      seller_id: updatedAuction.seller_id,
      status: updatedAuction.status,
      starting_price: Number(updatedAuction.starting_price),
      current_price: price,
      bid_count: 1,
      entry_fee: Number(updatedAuction.entry_fee),
      ends_at: updatedAuction.ends_at,
      starts_at: updatedAuction.starts_at,
      buy_now_price: null,
      reserve_met: reserveMetFor(updatedAuction.reserve_price, price),
      tier,
      tier_badge: tier,
    }
    return {
      bid,
      auction: summary,
      current_price: price,
      ends_at: updatedAuction.ends_at,
      status: updatedAuction.status,
      winner_bid_id: bid.id,
      winner_deadline_at: updatedAuction.winner_deadline_at,
      auction_id: updatedAuction.id,
      customer_id: input.customer_id,
    }
  }

  @InjectTransactionManager()
  async listMyBids(
    input: { customer_id: string; limit?: any; offset?: any },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ bids: any[]; count: number; limit: number; offset: number }> {
    const manager = sharedContext!.transactionManager as any
    const { limit, offset } = parsePagination({
      limit: input.limit,
      offset: input.offset,
    })
    const now = new Date()
    const countRows = await exec(manager,
      `SELECT COUNT(*)::int AS count FROM bid
        WHERE customer_id = $1 AND deleted_at IS NULL`,
      [input.customer_id]
    )
    const rows = await exec(manager,
      `SELECT b.id, b.auction_id, b.customer_id, b.amount, b.idempotency_key, b.created_at,
              a.status AS auction_status, a.starting_price, a.entry_fee,
              a.starts_at, a.ends_at, a.buy_now_price, a.product_id, a.seller_id,
              a.winner_customer_id, a.winner_bid_id,
              COALESCE(bs.max_amount, a.starting_price) AS auction_current_price,
              COALESCE(bs.bid_count, 0) AS auction_bid_count
         FROM bid b
         JOIN auction a ON a.id = b.auction_id AND a.deleted_at IS NULL
         LEFT JOIN LATERAL (
           SELECT MAX(x.amount) AS max_amount, COUNT(*)::int AS bid_count
             FROM bid x WHERE x.auction_id = a.id AND x.deleted_at IS NULL
         ) bs ON true
        WHERE b.customer_id = $1 AND b.deleted_at IS NULL
        ORDER BY b.created_at DESC, b.id DESC
        LIMIT $2 OFFSET $3`,
      [input.customer_id, limit, offset]
    )

    const highestCache = new Map<string, any>()
    const getHighest = async (auctionId: string) => {
      if (!highestCache.has(auctionId)) {
        const r = await exec(manager,
          `SELECT id, customer_id, amount
             FROM bid
            WHERE auction_id = $1 AND deleted_at IS NULL
            ORDER BY amount DESC, created_at ASC, id ASC
            LIMIT 1`,
          [auctionId]
        )
        highestCache.set(auctionId, r[0] ?? null)
      }
      return highestCache.get(auctionId)
    }

    const bids: any[] = []
    for (const row of rows) {
      const highest = await getHighest(row.auction_id)
      const ended = auctionIsEnded(
        { status: row.auction_status, ends_at: row.ends_at },
        now
      )
      let state: string
      if (ended) {
        const winnerBidId =
          row.winner_bid_id ??
          (row.auction_status === AuctionStatus.CANCELLED ||
          row.auction_status === AuctionStatus.NO_SALE ||
          row.auction_status === AuctionStatus.RESERVE_NOT_MET
            ? null
            : highest?.id ?? null)
        state = winnerBidId === row.id ? "won" : "lost"
      } else {
        state = highest?.id === row.id ? "winning" : "outbid"
      }
      const bidCount = Number(row.auction_bid_count ?? 0)
      bids.push({
        id: row.id,
        auction_id: row.auction_id,
        amount: Number(row.amount),
        idempotency_key: row.idempotency_key,
        created_at: row.created_at,
        state,
        auction: {
          id: row.auction_id,
          product_id: row.product_id,
          seller_id: row.seller_id,
          status: row.auction_status,
          starting_price: Number(row.starting_price),
          current_price: Number(row.auction_current_price ?? row.starting_price),
          bid_count: bidCount,
          entry_fee: Number(row.entry_fee),
          starts_at: row.starts_at,
          ends_at: row.ends_at,
          buy_now_price:
            bidCount > 0 || row.buy_now_price === null || row.buy_now_price === undefined
              ? null
              : Number(row.buy_now_price),
        },
      })
    }
    return {
      bids,
      count: Number(countRows[0]?.count ?? 0),
      limit,
      offset,
    }
  }

  @InjectTransactionManager()
  async listMyEntryFees(
    input: { customer_id: string; limit?: any; offset?: any },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ entry_fee_payments: any[]; count: number; limit: number; offset: number }> {
    const manager = sharedContext!.transactionManager as any
    const { limit, offset } = parsePagination({
      limit: input.limit,
      offset: input.offset,
    })
    const countRows = await exec(manager,
      `SELECT COUNT(*)::int AS count FROM entry_fee_payment
        WHERE customer_id = $1 AND deleted_at IS NULL`,
      [input.customer_id]
    )
    const rows = await exec(manager,
      `SELECT p.*, a.status AS auction_status, a.starting_price AS auction_starting_price,
              a.entry_fee AS auction_entry_fee, a.starts_at AS auction_starts_at,
              a.ends_at AS auction_ends_at, a.product_id AS auction_product_id,
              a.seller_id AS auction_seller_id, a.buy_now_price AS auction_buy_now_price
         FROM entry_fee_payment p
         LEFT JOIN auction a ON a.id = p.auction_id AND a.deleted_at IS NULL
        WHERE p.customer_id = $1 AND p.deleted_at IS NULL
        ORDER BY p.created_at DESC, p.id DESC
        LIMIT $2 OFFSET $3`,
      [input.customer_id, limit, offset]
    )
    const entry_fee_payments = rows.map((row: any) => ({
      id: row.id,
      auction_id: row.auction_id,
      customer_id: row.customer_id,
      amount: Number(row.amount),
      vat_amount: Number(row.vat_amount),
      status: row.status,
      transfer_reference: row.transfer_reference,
      confirmed_by: row.confirmed_by,
      confirmed_at: row.confirmed_at,
      refund_reason: row.refund_reason,
      created_at: row.created_at,
      updated_at: row.updated_at,
      auction: row.auction_status
        ? {
            id: row.auction_id,
            product_id: row.auction_product_id,
            seller_id: row.auction_seller_id,
            status: row.auction_status,
            starting_price: Number(row.auction_starting_price),
            entry_fee: Number(row.auction_entry_fee),
            starts_at: row.auction_starts_at,
            ends_at: row.auction_ends_at,
          }
        : null,
    }))
    return {
      entry_fee_payments,
      count: Number(countRows[0]?.count ?? 0),
      limit,
      offset,
    }
  }

  @InjectTransactionManager()
  async getWinnerContact(
    input: {
      auction_id: string
      actor_type: "customer" | "seller"
      actor_id: string
      seller_id?: string
    },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ auction_id: string; contact: any }> {
    const manager = sharedContext!.transactionManager as any
    const now = new Date()
    const rows = await exec(manager,
      `SELECT * FROM auction WHERE id = $1 AND deleted_at IS NULL`,
      [input.auction_id]
    )
    if (!rows.length) {
      throw notFound("not_found", "Not found")
    }
    const auction = rows[0]
    const ended = auctionIsEnded(auction, now)
    const winnerCustomerId = effectiveWinnerCustomerId(auction)
    if (!ended || !winnerCustomerId) {
      throw notFound("not_found", "Not found")
    }

    if (input.actor_type === "customer") {
      if (winnerCustomerId !== input.actor_id) {
        throw notFound("not_found", "Not found")
      }
      const contact = await loadSellerContact(manager, auction.seller_id)
      if (!contact) throw notFound("not_found", "Not found")
      return { auction_id: auction.id, contact }
    }

    if (
      input.actor_type === "seller" &&
      input.seller_id &&
      input.seller_id === auction.seller_id
    ) {
      const contact = await loadCustomerContact(manager, winnerCustomerId)
      if (!contact) throw notFound("not_found", "Not found")
      return { auction_id: auction.id, contact }
    }

    throw notFound("not_found", "Not found")
  }

  @InjectTransactionManager()
  async openDispute(
    input: {
      auction_id: string
      actor_type: "customer" | "seller"
      actor_id: string
      seller_id?: string
      reason: any
      evidence_text?: any
      file_refs?: any
    },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<any> {
    const manager = sharedContext!.transactionManager as any
    const now = new Date()
    const auction = await lockAuction(manager, input.auction_id)
    if (!auction) {
      throw notFound("auction_not_found", "Auction not found")
    }

    let openedBy: "buyer" | "vendor"
    const disputeWinnerId = effectiveWinnerCustomerId(auction)
    if (input.actor_type === "customer") {
      if (
        !disputeWinnerId ||
        disputeWinnerId !== input.actor_id ||
        !auctionIsEnded(auction, now)
      ) {
        throw forbidden(
          "dispute_not_allowed",
          "Only the auction winner or seller can open a dispute"
        )
      }
      openedBy = "buyer"
    } else if (input.actor_type === "seller") {
      if (!input.seller_id || input.seller_id !== auction.seller_id) {
        throw forbidden(
          "dispute_not_allowed",
          "Only the auction winner or seller can open a dispute"
        )
      }
      openedBy = "vendor"
    } else {
      throw forbidden(
        "dispute_not_allowed",
        "Only the auction winner or seller can open a dispute"
      )
    }

    if (!isNonEmptyString(input.reason)) {
      throw badRequest("reason_required", "reason is required")
    }
    if (
      input.evidence_text !== undefined &&
      input.evidence_text !== null &&
      typeof input.evidence_text !== "string"
    ) {
      throw badRequest("invalid_evidence_text", "evidence_text must be a string")
    }
    let fileRefs: string[] = []
    if (input.file_refs !== undefined && input.file_refs !== null) {
      if (
        !Array.isArray(input.file_refs) ||
        input.file_refs.some((f: any) => typeof f !== "string")
      ) {
        throw badRequest("invalid_file_refs", "file_refs must be an array of strings")
      }
      fileRefs = input.file_refs
    }

    const existingOpen = await exec(manager,
      `SELECT id FROM dispute
        WHERE auction_id = $1 AND status = 'open' AND deleted_at IS NULL
        LIMIT 1`,
      [auction.id]
    )
    if (existingOpen.length) {
      throw conflict("dispute_already_open", "An open dispute already exists for this auction")
    }

    const evidence = {
      text: typeof input.evidence_text === "string" ? input.evidence_text : "",
      file_refs: fileRefs,
    }
    const inserted = await exec(manager,
      `INSERT INTO dispute (id, auction_id, opened_by, reason, evidence, status)
       VALUES ($1,$2,$3,$4,$5::jsonb,'open') RETURNING *`,
      [
        makeId("disp"),
        auction.id,
        openedBy,
        input.reason.trim(),
        JSON.stringify(evidence),
      ]
    )
    return {
      dispute: inserted[0],
      auction_id: auction.id,
      opened_by: openedBy,
      actor_type: input.actor_type,
      actor_id: input.actor_id,
      winner_customer_id: disputeWinnerId,
      seller_id: auction.seller_id,
    }
  }

  @InjectTransactionManager()
  async listMyDisputes(
    input: { customer_id: string; limit?: any; offset?: any },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ disputes: any[]; count: number; limit: number; offset: number }> {
    const manager = sharedContext!.transactionManager as any
    const { limit, offset } = parsePagination({
      limit: input.limit,
      offset: input.offset,
    })
    const countRows = await exec(manager,
      `SELECT COUNT(*)::int AS count
         FROM dispute d
         JOIN auction a ON a.id = d.auction_id AND a.deleted_at IS NULL
        WHERE d.deleted_at IS NULL
          AND (a.winner_customer_id = $1 OR a.second_chance_customer_id = $1)`,
      [input.customer_id]
    )
    const rows = await exec(manager,
      `SELECT d.*
         FROM dispute d
         JOIN auction a ON a.id = d.auction_id AND a.deleted_at IS NULL
        WHERE d.deleted_at IS NULL
          AND (a.winner_customer_id = $1 OR a.second_chance_customer_id = $1)
        ORDER BY d.created_at DESC, d.id DESC
        LIMIT $2 OFFSET $3`,
      [input.customer_id, limit, offset]
    )
    return {
      disputes: rows,
      count: Number(countRows[0]?.count ?? 0),
      limit,
      offset,
    }
  }

  // -------------------------------------------------------------------------
  // Admin entry fee payments
  // -------------------------------------------------------------------------

  @InjectTransactionManager()
  async listEntryFeeQueue(
    input: {
      status?: string
      auction_id?: string
      limit?: any
      offset?: any
    },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ entry_fee_payments: any[]; count: number; limit: number; offset: number }> {
    const manager = sharedContext!.transactionManager as any
    const { limit, offset } = parsePagination({
      limit: input.limit,
      offset: input.offset,
    })
    const params: any[] = []
    const clauses: string[] = ["deleted_at IS NULL"]
    if (input.status !== undefined && input.status !== "") {
      const status = validateEnumValue(
        input.status,
        ENTRY_FEE_STATUSES,
        "invalid_status",
        "status"
      )
      params.push(status)
      clauses.push(`status = $${params.length}`)
    }
    if (input.auction_id !== undefined && input.auction_id !== "") {
      params.push(input.auction_id)
      clauses.push(`auction_id = $${params.length}`)
    }
    const where = clauses.join(" AND ")
    const countRows = await exec(manager,
      `SELECT COUNT(*)::int AS count FROM entry_fee_payment WHERE ${where}`,
      params
    )
    const rows = await exec(manager,
      `SELECT * FROM entry_fee_payment
        WHERE ${where}
        ORDER BY created_at DESC, id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    )
    return {
      entry_fee_payments: rows,
      count: Number(countRows[0]?.count ?? 0),
      limit,
      offset,
    }
  }

  @InjectTransactionManager()
  async confirmEntryFee(
    input: { payment_id: string; admin_id: string },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ entry_fee_payment: any; ledger_entry: any }> {
    const manager = sharedContext!.transactionManager as any
    const rows = await exec(manager,
      `SELECT * FROM entry_fee_payment
        WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
      [input.payment_id]
    )
    if (!rows.length) {
      throw notFound("entry_fee_payment_not_found", "Entry fee payment not found")
    }
    const payment = rows[0]
    if (payment.status !== EntryFeePaymentStatus.PENDING_CONFIRMATION) {
      throw conflict(
        "invalid_entry_fee_status",
        "Only pending_confirmation entry fee payments can be confirmed"
      )
    }
    const updated = await exec(manager,
      `UPDATE entry_fee_payment
          SET status = 'confirmed', confirmed_by = $2, confirmed_at = now(), updated_at = now()
        WHERE id = $1 RETURNING *`,
      [payment.id, input.admin_id]
    )
    const updatedPayment = updated[0]
    const ledger = await appendLedger(manager, {
      type: LedgerEntryType.ENTRY_FEE,
      amount: Number(updatedPayment.amount),
      vat_amount: Number(updatedPayment.vat_amount),
      status: LedgerEntryStatus.CONFIRMED,
      actor_type: LedgerActorType.CUSTOMER,
      actor_id: updatedPayment.customer_id,
      source_type: LedgerSourceType.ENTRY_FEE_PAYMENT,
      source_id: updatedPayment.id,
      transfer_reference: updatedPayment.transfer_reference,
      note: null,
    })
    return { entry_fee_payment: updatedPayment, ledger_entry: ledger }
  }

  @InjectTransactionManager()
  async rejectEntryFee(
    input: { payment_id: string; admin_id: string; reason?: any },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ entry_fee_payment: any; ledger_entry: any }> {
    const manager = sharedContext!.transactionManager as any
    if (
      input.reason !== undefined &&
      input.reason !== null &&
      typeof input.reason !== "string"
    ) {
      throw badRequest("invalid_reason", "reason must be a string")
    }
    const rows = await exec(manager,
      `SELECT * FROM entry_fee_payment
        WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
      [input.payment_id]
    )
    if (!rows.length) {
      throw notFound("entry_fee_payment_not_found", "Entry fee payment not found")
    }
    const payment = rows[0]
    if (payment.status !== EntryFeePaymentStatus.PENDING_CONFIRMATION) {
      throw conflict(
        "invalid_entry_fee_status",
        "Only pending_confirmation entry fee payments can be rejected"
      )
    }
    const reason =
      typeof input.reason === "string" && input.reason.trim()
        ? input.reason.trim()
        : "rejected"
    const updated = await exec(manager,
      `UPDATE entry_fee_payment
          SET status = 'refunded', refund_reason = $2, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [payment.id, reason]
    )
    const updatedPayment = updated[0]
    const ledger = await appendLedger(manager, {
      type: LedgerEntryType.REFUND,
      amount: Number(updatedPayment.amount),
      vat_amount: Number(updatedPayment.vat_amount),
      status: LedgerEntryStatus.REFUNDED,
      actor_type: LedgerActorType.CUSTOMER,
      actor_id: updatedPayment.customer_id,
      source_type: LedgerSourceType.ENTRY_FEE_PAYMENT,
      source_id: updatedPayment.id,
      transfer_reference: updatedPayment.transfer_reference,
      note: reason,
    })
    return { entry_fee_payment: updatedPayment, ledger_entry: ledger }
  }

  // -------------------------------------------------------------------------
  // Tier purchases
  // -------------------------------------------------------------------------

  @InjectTransactionManager()
  async requestTierPurchase(
    input: {
      seller_id: string
      product_id?: any
      auction_id?: any
      tier: any
      duration_kind: any
      transfer_reference: any
    },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<any> {
    const manager = sharedContext!.transactionManager as any
    const tier = validateEnumValue(
      input.tier,
      TIER_VALUES,
      "invalid_tier",
      "tier"
    )
    if (typeof tier !== "number" || !Number.isInteger(tier)) {
      throw badRequest("invalid_tier", "tier must be one of 1, 2, 3")
    }
    const durationKind = validateEnumValue(
      input.duration_kind,
      DURATION_KINDS,
      "invalid_duration_kind",
      "duration_kind"
    )
    if (!isNonEmptyString(input.transfer_reference)) {
      throw badRequest("transfer_reference_required", "transfer_reference is required")
    }

    let productId: string | null = null
    let auctionId: string | null = null

    if (isNonEmptyString(input.auction_id)) {
      const auctionRows = await exec(manager,
        `SELECT * FROM auction
          WHERE id = $1 AND seller_id = $2 AND deleted_at IS NULL`,
        [input.auction_id.trim(), input.seller_id]
      )
      if (!auctionRows.length) {
        throw notFound("auction_not_found", "Auction not found")
      }
      auctionId = auctionRows[0].id
      productId = auctionRows[0].product_id
      if (
        isNonEmptyString(input.product_id) &&
        input.product_id.trim() !== productId
      ) {
        throw badRequest(
          "product_auction_mismatch",
          "product_id does not match the auction's product"
        )
      }
    } else if (isNonEmptyString(input.product_id)) {
      productId = input.product_id.trim()
      const link = await exec(manager,
        `SELECT id FROM seller_seller_product_product
          WHERE seller_id = $1 AND product_id = $2 AND deleted_at IS NULL
          LIMIT 1`,
        [input.seller_id, productId]
      )
      if (!link.length) {
        throw notFound("product_not_found", "Product not found")
      }
    } else {
      throw badRequest(
        "product_or_auction_required",
        "product_id or auction_id is required"
      )
    }

    const settings = await getSettingsMap(manager)
    const price = toNumberSetting(
      settings,
      `tier.price.${tier}.${durationKind}`
    )
    const slotCap = toNumberSetting(settings, `tier.slot_cap.${tier}`)

    const inserted = await exec(manager,
      `INSERT INTO tier_purchase (
         id, seller_id, product_id, auction_id, tier, duration_kind,
         price, status, assigned_by, transfer_reference
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'requested','vendor',$8)
       RETURNING *`,
      [
        makeId("tpur"),
        input.seller_id,
        productId,
        auctionId,
        tier,
        durationKind,
        price,
        input.transfer_reference.trim(),
      ]
    )
    const purchase = inserted[0]

    if (productId) {
      await insertPivot(
        manager,
        "product_product_auction_tier_purchase",
        "product_id",
        productId,
        "tier_purchase_id",
        purchase.id
      )
    }
    await insertPivot(
      manager,
      "seller_seller_auction_tier_purchase",
      "seller_id",
      input.seller_id,
      "tier_purchase_id",
      purchase.id
    )

    const vatAmount = computeVat(price)
    const ledger = await appendLedger(manager, {
      type: LedgerEntryType.TIER_FEE,
      amount: price,
      vat_amount: vatAmount,
      status: LedgerEntryStatus.PENDING,
      actor_type: LedgerActorType.SELLER,
      actor_id: input.seller_id,
      source_type: LedgerSourceType.TIER_PURCHASE,
      source_id: purchase.id,
      transfer_reference: purchase.transfer_reference,
      note: null,
    })

    const occupancyRows = await exec(manager,
      `SELECT COUNT(*)::int AS count FROM tier_purchase
        WHERE tier = $1 AND status = 'active' AND deleted_at IS NULL`,
      [tier]
    )
    const queueRows = await exec(manager,
      `SELECT COUNT(*)::int AS count FROM tier_purchase
        WHERE tier = $1 AND status = 'queued' AND deleted_at IS NULL`,
      [tier]
    )

    return {
      tier_purchase: purchase,
      ledger_entry: ledger,
      slot_occupancy: Number(occupancyRows[0]?.count ?? 0),
      slot_cap: slotCap,
      queue_length: Number(queueRows[0]?.count ?? 0),
      seller_id: input.seller_id,
    }
  }

  @InjectTransactionManager()
  async listTierPurchaseRequests(
    input: {
      seller_id?: string
      status?: string
      limit?: any
      offset?: any
    },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{
    tier_purchases: any[]
    count: number
    limit: number
    offset: number
    slots_by_tier: Record<string, any>
  }> {
    const manager = sharedContext!.transactionManager as any
    const { limit, offset } = parsePagination({
      limit: input.limit,
      offset: input.offset,
    })
    const params: any[] = []
    const clauses: string[] = ["deleted_at IS NULL"]
    if (input.seller_id) {
      params.push(input.seller_id)
      clauses.push(`seller_id = $${params.length}`)
    }
    if (input.status !== undefined && input.status !== "") {
      const status = validateEnumValue(
        input.status,
        TIER_PURCHASE_STATUSES,
        "invalid_status",
        "status"
      )
      params.push(status)
      clauses.push(`status = $${params.length}`)
    }
    const where = clauses.join(" AND ")
    const countRows = await exec(manager,
      `SELECT COUNT(*)::int AS count FROM tier_purchase WHERE ${where}`,
      params
    )
    const rows = await exec(manager,
      `SELECT * FROM tier_purchase
        WHERE ${where}
        ORDER BY created_at DESC, id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    )

    const settings = await getSettingsMap(manager)
    const slotsByTier: Record<string, any> = {}
    const slotByTierNumber: Record<number, any> = {}
    for (const tier of TIER_VALUES) {
      const tierNumber = Number(tier)
      const occupancyRows = await exec(manager,
        `SELECT COUNT(*)::int AS count FROM tier_purchase
          WHERE tier = $1 AND status = 'active' AND deleted_at IS NULL`,
        [tierNumber]
      )
      const queueRows = await exec(manager,
        `SELECT COUNT(*)::int AS count FROM tier_purchase
          WHERE tier = $1 AND status = 'queued' AND deleted_at IS NULL`,
        [tierNumber]
      )
      const info = {
        tier: tierNumber,
        slot_occupancy: Number(occupancyRows[0]?.count ?? 0),
        slot_cap: toNumberSetting(settings, `tier.slot_cap.${tierNumber}`),
        queue_length: Number(queueRows[0]?.count ?? 0),
      }
      slotsByTier[String(tierNumber)] = info
      slotByTierNumber[tierNumber] = info
    }
    const enrichedRows = rows.map((row: any) => {
      const info = slotByTierNumber[Number(row.tier)] ?? {
        slot_occupancy: 0,
        slot_cap: toNumberSetting(settings, `tier.slot_cap.${Number(row.tier)}`),
        queue_length: 0,
      }
      return {
        ...row,
        slot_occupancy: info.slot_occupancy,
        slot_cap: info.slot_cap,
        queue_length: info.queue_length,
      }
    })
    return {
      tier_purchases: enrichedRows,
      count: Number(countRows[0]?.count ?? 0),
      limit,
      offset,
      slots_by_tier: slotsByTier,
    }
  }

  @InjectTransactionManager()
  async confirmTierPurchasePayment(
    input: { purchase_id: string; admin_id: string },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ tier_purchase: any; ledger_entry: any }> {
    const manager = sharedContext!.transactionManager as any
    const rows = await exec(manager,
      `SELECT * FROM tier_purchase
        WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
      [input.purchase_id]
    )
    if (!rows.length) {
      throw notFound("tier_purchase_not_found", "Tier purchase not found")
    }
    const purchase = rows[0]
    if (purchase.status !== TierPurchaseStatus.REQUESTED) {
      throw conflict(
        "invalid_tier_purchase_status",
        "Only requested tier purchases can have payment confirmed"
      )
    }
    const updated = await exec(manager,
      `UPDATE tier_purchase
          SET status = 'paid_confirmed', confirmed_by = $2, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [purchase.id, input.admin_id]
    )
    const updatedPurchase = updated[0]
    const price = Number(updatedPurchase.price)
    const vatAmount = computeVat(price)
    const ledger = await appendLedger(manager, {
      type: LedgerEntryType.TIER_FEE,
      amount: price,
      vat_amount: vatAmount,
      status: LedgerEntryStatus.CONFIRMED,
      actor_type: LedgerActorType.SELLER,
      actor_id: updatedPurchase.seller_id,
      source_type: LedgerSourceType.TIER_PURCHASE,
      source_id: updatedPurchase.id,
      transfer_reference: updatedPurchase.transfer_reference,
      note: null,
    })
    return { tier_purchase: updatedPurchase, ledger_entry: ledger }
  }

  @InjectTransactionManager()
  async assignTierPurchase(
    input: {
      admin_id: string
      seller_id?: any
      product_id?: any
      auction_id?: any
      tier: any
      duration_kind: any
      transfer_reference?: any
    },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ tier_purchase: any; ledger_entry: any }> {
    const manager = sharedContext!.transactionManager as any
    const tier = validateEnumValue(
      input.tier,
      TIER_VALUES,
      "invalid_tier",
      "tier"
    )
    if (typeof tier !== "number" || !Number.isInteger(tier)) {
      throw badRequest("invalid_tier", "tier must be one of 1, 2, 3")
    }
    const durationKind = validateEnumValue(
      input.duration_kind,
      DURATION_KINDS,
      "invalid_duration_kind",
      "duration_kind"
    )
    if (
      input.transfer_reference !== undefined &&
      input.transfer_reference !== null &&
      typeof input.transfer_reference !== "string"
    ) {
      throw badRequest("invalid_transfer_reference", "transfer_reference must be a string")
    }

    let sellerId: string | null = isNonEmptyString(input.seller_id)
      ? input.seller_id.trim()
      : null
    let productId: string | null = isNonEmptyString(input.product_id)
      ? input.product_id.trim()
      : null
    let auctionId: string | null = isNonEmptyString(input.auction_id)
      ? input.auction_id.trim()
      : null

    if (auctionId) {
      const auctionRows = await exec(manager,
        `SELECT * FROM auction WHERE id = $1 AND deleted_at IS NULL`,
        [auctionId]
      )
      if (!auctionRows.length) {
        throw notFound("auction_not_found", "Auction not found")
      }
      const auction = auctionRows[0]
      if (sellerId && sellerId !== auction.seller_id) {
        throw badRequest(
          "invalid_tier_target",
          "seller_id does not match the auction's seller"
        )
      }
      if (productId && productId !== auction.product_id) {
        throw badRequest(
          "product_auction_mismatch",
          "product_id does not match the auction's product"
        )
      }
      sellerId = auction.seller_id
      productId = auction.product_id
    } else if (productId) {
      if (sellerId) {
        const link = await exec(manager,
          `SELECT id FROM seller_seller_product_product
            WHERE seller_id = $1 AND product_id = $2 AND deleted_at IS NULL
            LIMIT 1`,
          [sellerId, productId]
        )
        if (!link.length) {
          throw badRequest(
            "invalid_tier_target",
            "Product does not belong to seller"
          )
        }
      } else {
        const links = await exec(manager,
          `SELECT seller_id FROM seller_seller_product_product
            WHERE product_id = $1 AND deleted_at IS NULL
            ORDER BY id ASC LIMIT 1`,
          [productId]
        )
        if (!links.length) {
          throw notFound("product_not_found", "Product not found")
        }
        sellerId = links[0].seller_id
      }
    } else {
      throw badRequest(
        "product_or_auction_required",
        "product_id or auction_id is required"
      )
    }

    const sellerRows = await exec(manager,
      `SELECT id FROM seller WHERE id = $1 AND deleted_at IS NULL`,
      [sellerId]
    )
    if (!sellerRows.length) {
      throw notFound("seller_not_found", "Seller not found")
    }

    const inserted = await exec(manager,
      `INSERT INTO tier_purchase (
         id, seller_id, product_id, auction_id, tier, duration_kind,
         price, status, assigned_by, transfer_reference, confirmed_by
       ) VALUES ($1,$2,$3,$4,$5,$6,0,'paid_confirmed','owner',$7,$8)
       RETURNING *`,
      [
        makeId("tpur"),
        sellerId,
        productId,
        auctionId,
        tier,
        durationKind,
        typeof input.transfer_reference === "string" && input.transfer_reference.trim()
          ? input.transfer_reference.trim()
          : null,
        input.admin_id,
      ]
    )
    const purchase = inserted[0]

    if (productId) {
      await insertPivot(
        manager,
        "product_product_auction_tier_purchase",
        "product_id",
        productId,
        "tier_purchase_id",
        purchase.id
      )
    }
    if (sellerId) {
      await insertPivot(
        manager,
        "seller_seller_auction_tier_purchase",
        "seller_id",
        sellerId,
        "tier_purchase_id",
        purchase.id
      )
    }

    const ledger = await appendLedger(manager, {
      type: LedgerEntryType.TIER_FEE,
      amount: 0,
      vat_amount: 0,
      status: LedgerEntryStatus.WAIVED,
      actor_type: LedgerActorType.SELLER,
      actor_id: sellerId!,
      source_type: LedgerSourceType.TIER_PURCHASE,
      source_id: purchase.id,
      transfer_reference: purchase.transfer_reference,
      note: "owner_assigned",
    })
    return { tier_purchase: purchase, ledger_entry: ledger }
  }

  @InjectTransactionManager()
  async revokeTierPurchase(
    input: { purchase_id: string; admin_id: string },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{
    tier_purchase: any
    ledger_entry: any
    tier_events: any[]
    tier_notifications: NotificationRecord[]
  }> {
    const manager = sharedContext!.transactionManager as any
    const rows = await exec(manager,
      `SELECT * FROM tier_purchase
        WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
      [input.purchase_id]
    )
    if (!rows.length) {
      throw notFound("tier_purchase_not_found", "Tier purchase not found")
    }
    const purchase = rows[0]
    const allowed = [
      TierPurchaseStatus.REQUESTED,
      TierPurchaseStatus.PAID_CONFIRMED,
      TierPurchaseStatus.ACTIVE,
      TierPurchaseStatus.QUEUED,
    ]
    if (!allowed.includes(purchase.status)) {
      throw conflict(
        "invalid_tier_purchase_status",
        "Tier purchase cannot be revoked in its current status"
      )
    }
    const updated = await exec(manager,
      `UPDATE tier_purchase SET status = 'revoked', updated_at = now()
        WHERE id = $1 RETURNING *`,
      [input.purchase_id]
    )
    const updatedPurchase = updated[0]

    // Revocation is a tier-fee state change: record it as a new ledger row
    // instead of touching the rows written on request/confirmation.
    const price = Number(updatedPurchase.price)
    const wasPaid = purchase.status !== TierPurchaseStatus.REQUESTED
    const ledger = await appendLedger(manager, {
      type: wasPaid ? LedgerEntryType.REFUND : LedgerEntryType.TIER_FEE,
      amount: price,
      vat_amount: computeVat(price),
      status: wasPaid ? LedgerEntryStatus.REFUNDED : LedgerEntryStatus.WAIVED,
      actor_type: LedgerActorType.SELLER,
      actor_id: updatedPurchase.seller_id,
      source_type: LedgerSourceType.TIER_PURCHASE,
      source_id: updatedPurchase.id,
      transfer_reference: updatedPurchase.transfer_reference,
      note: "tier_revoked",
    })

    const now = new Date()
    const events: any[] = []
    const notifications: NotificationRecord[] = []
    if (purchase.status === TierPurchaseStatus.ACTIVE) {
      events.push(tierEvent("tier.expired", updatedPurchase))
      const emailCache = new Map<string, string | null>()
      notifications.push(
        await tierNotificationRecord(manager, "tier_expired", updatedPurchase, emailCache)
      )
    }
    const reconciled = await reconcileTier(manager, Number(updatedPurchase.tier), now)
    events.push(...reconciled.events)
    notifications.push(...reconciled.notifications)

    return {
      tier_purchase: updatedPurchase,
      ledger_entry: ledger,
      tier_events: events,
      tier_notifications: notifications,
    }
  }

  // -------------------------------------------------------------------------
  // Disputes
  // -------------------------------------------------------------------------

  @InjectTransactionManager()
  async listDisputeQueue(
    input: { status?: string; limit?: any; offset?: any },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ disputes: any[]; count: number; limit: number; offset: number }> {
    const manager = sharedContext!.transactionManager as any
    const { limit, offset } = parsePagination({
      limit: input.limit,
      offset: input.offset,
    })
    const params: any[] = []
    const clauses: string[] = ["deleted_at IS NULL"]
    if (input.status !== undefined && input.status !== "") {
      const status = validateEnumValue(
        input.status,
        DISPUTE_STATUSES,
        "invalid_status",
        "status"
      )
      params.push(status)
      clauses.push(`status = $${params.length}`)
    }
    const where = clauses.join(" AND ")
    const countRows = await exec(manager,
      `SELECT COUNT(*)::int AS count FROM dispute WHERE ${where}`,
      params
    )
    const rows = await exec(manager,
      `SELECT * FROM dispute
        WHERE ${where}
        ORDER BY created_at DESC, id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    )
    return {
      disputes: rows,
      count: Number(countRows[0]?.count ?? 0),
      limit,
      offset,
    }
  }

  @InjectTransactionManager()
  async decideDispute(
    input: {
      dispute_id: string
      admin_id: string
      decision: any
      note?: any
    },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<any> {
    const manager = sharedContext!.transactionManager as any
    const decision = validateEnumValue(
      input.decision,
      ["upheld", "rejected"],
      "invalid_decision",
      "decision"
    )
    if (input.note !== undefined && input.note !== null && typeof input.note !== "string") {
      throw badRequest("invalid_note", "note must be a string")
    }
    const note = typeof input.note === "string" ? input.note : null

    const rows = await exec(manager,
      `SELECT * FROM dispute
        WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
      [input.dispute_id]
    )
    if (!rows.length) {
      throw notFound("dispute_not_found", "Dispute not found")
    }
    const dispute = rows[0]
    if (dispute.status !== DisputeStatus.OPEN) {
      throw conflict("invalid_dispute_status", "Only open disputes can be decided")
    }

    const now = new Date()
    let refundDueAt: Date | null = null
    let refundedPayment: any = null
    let ledgerEntry: any = null
    let refundAmount = 0
    let vatAmount = 0

    if (decision === "upheld") {
      const settings = await getSettingsMap(manager)
      const days = toNumberSetting(settings, "dispute.refund_days")
      refundDueAt = new Date(now.getTime() + days * DAY_MS)

      const auctionRows = await exec(manager,
        `SELECT id, seller_id, winner_customer_id FROM auction
          WHERE id = $1 AND deleted_at IS NULL`,
        [dispute.auction_id]
      )
      const auction = auctionRows[0]
      if (auction?.winner_customer_id) {
        const payments = await exec(manager,
          `SELECT * FROM entry_fee_payment
            WHERE auction_id = $1 AND customer_id = $2 AND deleted_at IS NULL
            ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
          [auction.id, auction.winner_customer_id]
        )
        const payment = payments[0]
        if (
          payment &&
          (payment.status === EntryFeePaymentStatus.PENDING_CONFIRMATION ||
            payment.status === EntryFeePaymentStatus.CONFIRMED)
        ) {
          const updatedPayment = await exec(manager,
            `UPDATE entry_fee_payment
                SET status = 'refunded', refund_reason = 'dispute_upheld', updated_at = now()
              WHERE id = $1 RETURNING *`,
            [payment.id]
          )
          refundedPayment = updatedPayment[0]
          refundAmount = Number(refundedPayment.amount)
          vatAmount = Number(refundedPayment.vat_amount)
          ledgerEntry = await appendLedger(manager, {
            type: LedgerEntryType.REFUND,
            amount: refundAmount,
            vat_amount: vatAmount,
            status: LedgerEntryStatus.REFUNDED,
            actor_type: LedgerActorType.CUSTOMER,
            actor_id: refundedPayment.customer_id,
            source_type: LedgerSourceType.ENTRY_FEE_PAYMENT,
            source_id: refundedPayment.id,
            transfer_reference: refundedPayment.transfer_reference,
            note: "dispute_upheld",
          })
        }
      }

      const updated = await exec(manager,
        `UPDATE dispute
            SET status = 'upheld', decided_by = $2, decision_note = $3,
                refund_due_at = $4, updated_at = now()
          WHERE id = $1 RETURNING *`,
        [dispute.id, input.admin_id, note, refundDueAt]
      )
      return {
        dispute: updated[0],
        refunded_entry_fee_payment: refundedPayment,
        ledger_entry: ledgerEntry,
        refund_amount: refundAmount,
        vat_amount: vatAmount,
        auction_seller_id: auction?.seller_id ?? null,
        winner_customer_id: auction?.winner_customer_id ?? null,
        decision,
      }
    }

    const updated = await exec(manager,
      `UPDATE dispute
          SET status = 'rejected', decided_by = $2, decision_note = $3,
              resolved_at = now(), updated_at = now()
        WHERE id = $1 RETURNING *`,
      [dispute.id, input.admin_id, note]
    )
    const auctionRows = await exec(manager,
      `SELECT id, seller_id, winner_customer_id FROM auction
        WHERE id = $1 AND deleted_at IS NULL`,
      [dispute.auction_id]
    )
    const auction = auctionRows[0]
    return {
      dispute: updated[0],
      refunded_entry_fee_payment: null,
      ledger_entry: null,
      refund_amount: 0,
      vat_amount: 0,
      auction_seller_id: auction?.seller_id ?? null,
      winner_customer_id: auction?.winner_customer_id ?? null,
      decision,
    }
  }

  // -------------------------------------------------------------------------
  // Scheduled jobs (Stage A3)
  // -------------------------------------------------------------------------

  @InjectTransactionManager()
  async processAuctionLifecycle(
    input: { auction_id: string; now: Date },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<any> {
    const manager = sharedContext!.transactionManager as any
    const now = input.now instanceof Date ? input.now : new Date(input.now)
    const nowMs = now.getTime()
    const out: {
      events: any[]
      notifications: NotificationRecord[]
      started: boolean
      closed: boolean
      ended_status: string | null
      second_chance: boolean
      no_sale: boolean
    } = {
      events: [],
      notifications: [],
      started: false,
      closed: false,
      ended_status: null,
      second_chance: false,
      no_sale: false,
    }

    let current = await lockAuction(manager, input.auction_id)
    if (!current) return out

    if (
      current.status === AuctionStatus.SCHEDULED &&
      new Date(current.starts_at).getTime() <= nowMs
    ) {
      const updatedRows = await exec(manager,
        `UPDATE auction SET status = 'live', updated_at = now()
          WHERE id = $1 RETURNING *`,
        [current.id]
      )
      current = updatedRows[0]
      out.started = true
      out.events.push({
        name: "auction.started",
        data: {
          auction_id: current.id,
          seller_id: current.seller_id,
          starts_at: current.starts_at,
          ends_at: current.ends_at,
        },
      })
    }

    if (
      current.status === AuctionStatus.LIVE &&
      new Date(current.ends_at).getTime() <= nowMs
    ) {
      const bidRows = await getBidRows(manager, current.id)
      const stats = summarizeBids(bidRows)
      const productTitle = await getProductTitle(manager, current.product_id)
      const sellerEmail = await getSellerEmail(manager, current.seller_id)
      const baseData = { product_title: productTitle, auction_id: current.id }

      if (!stats.highestBid) {
        const updatedRows = await exec(manager,
          `UPDATE auction
              SET status = 'no_sale', winner_customer_id = NULL,
                  winner_bid_id = NULL, second_chance_customer_id = NULL,
                  second_chance_expires_at = NULL, updated_at = now()
            WHERE id = $1 RETURNING *`,
          [current.id]
        )
        current = updatedRows[0]
        out.closed = true
        out.ended_status = "no_sale"
        out.no_sale = true
        out.events.push({
          name: "auction.ended",
          data: {
            auction_id: current.id,
            seller_id: current.seller_id,
            status: "no_sale",
            final_price: Number(current.starting_price),
            bid_count: 0,
          },
        })
        out.events.push({
          name: "auction.no_sale",
          data: {
            auction_id: current.id,
            seller_id: current.seller_id,
            reason: "no_bids",
          },
        })
        out.notifications.push({
          type: "no_sale",
          scope_id: current.id,
          user_id: current.seller_id,
          role: "seller",
          email: sellerEmail,
          resource_type: "auction",
          data: { ...baseData, role: "seller", reason: "no_bids" },
        })
        return out
      }

      const finalPrice = Number(stats.highestBid.amount)
      const reservePrice =
        current.reserve_price === null || current.reserve_price === undefined
          ? null
          : Number(current.reserve_price)
      if (reservePrice !== null && finalPrice < reservePrice) {
        const updatedRows = await exec(manager,
          `UPDATE auction
              SET status = 'reserve_not_met', winner_customer_id = NULL,
                  winner_bid_id = NULL, second_chance_customer_id = NULL,
                  second_chance_expires_at = NULL, updated_at = now()
            WHERE id = $1 RETURNING *`,
          [current.id]
        )
        current = updatedRows[0]
        out.closed = true
        out.ended_status = "reserve_not_met"
        out.events.push({
          name: "auction.ended",
          data: {
            auction_id: current.id,
            seller_id: current.seller_id,
            status: "reserve_not_met",
            final_price: finalPrice,
            bid_count: stats.bidCount,
          },
        })
        out.events.push({
          name: "auction.reserve_not_met",
          data: {
            auction_id: current.id,
            seller_id: current.seller_id,
            final_price: finalPrice,
            bid_count: stats.bidCount,
          },
        })
        out.notifications.push({
          type: "reserve_not_met",
          scope_id: current.id,
          user_id: current.seller_id,
          role: "seller",
          email: sellerEmail,
          resource_type: "auction",
          data: {
            ...baseData,
            role: "seller",
            amount: finalPrice,
          },
        })
        return out
      }

      const deadline = new Date(nowMs + WINNER_WINDOW_MS)
      const winnerCustomerId = stats.highestBid.customer_id
      const winnerBidId = stats.highestBid.id
      const updatedRows = await exec(manager,
        `UPDATE auction
            SET status = 'winner_pending', winner_customer_id = $2,
                winner_bid_id = $3, winner_deadline_at = $4,
                second_chance_customer_id = NULL,
                second_chance_expires_at = NULL, updated_at = now()
          WHERE id = $1 RETURNING *`,
        [current.id, winnerCustomerId, winnerBidId, deadline]
      )
      current = updatedRows[0]
      out.closed = true
      out.ended_status = "winner_pending"
      const winnerEmail = await getCustomerEmail(manager, winnerCustomerId)
      out.events.push({
        name: "auction.ended",
        data: {
          auction_id: current.id,
          seller_id: current.seller_id,
          status: "winner_pending",
          final_price: finalPrice,
          bid_count: stats.bidCount,
          winner_customer_id: winnerCustomerId,
          winner_bid_id: winnerBidId,
        },
      })
      out.events.push({
        name: "auction.won",
        data: {
          auction_id: current.id,
          seller_id: current.seller_id,
          winner_customer_id: winnerCustomerId,
          winner_bid_id: winnerBidId,
          amount: finalPrice,
          deadline,
        },
      })
      out.notifications.push({
        type: "won",
        scope_id: current.id,
        user_id: winnerCustomerId,
        role: "customer",
        email: winnerEmail,
        resource_type: "auction",
        data: {
          ...baseData,
          role: "winner",
          amount: finalPrice,
          deadline,
        },
      })
      out.notifications.push({
        type: "won",
        scope_id: current.id,
        user_id: current.seller_id,
        role: "seller",
        email: sellerEmail,
        resource_type: "auction",
        data: {
          ...baseData,
          role: "seller",
          amount: finalPrice,
          deadline,
        },
      })
      return out
    }

    if (current.status === AuctionStatus.WINNER_PENDING) {
      const productTitle = await getProductTitle(manager, current.product_id)
      const sellerEmail = await getSellerEmail(manager, current.seller_id)
      const baseData = { product_title: productTitle, auction_id: current.id }
      const secondChanceId = current.second_chance_customer_id
      const secondChanceExpiresAt = current.second_chance_expires_at
        ? new Date(current.second_chance_expires_at)
        : null
      const winnerDeadlineAt = current.winner_deadline_at
        ? new Date(current.winner_deadline_at)
        : new Date(new Date(current.updated_at).getTime() + WINNER_WINDOW_MS)

      if (
        secondChanceId &&
        secondChanceExpiresAt &&
        secondChanceExpiresAt.getTime() <= nowMs
      ) {
        const runnerUpEmail = await getCustomerEmail(manager, secondChanceId)
        const updatedRows = await exec(manager,
          `UPDATE auction
              SET status = 'no_sale', winner_customer_id = NULL,
                  winner_bid_id = NULL, second_chance_customer_id = NULL,
                  second_chance_expires_at = NULL, updated_at = now()
            WHERE id = $1 RETURNING *`,
          [current.id]
        )
        current = updatedRows[0]
        out.closed = true
        out.ended_status = "no_sale"
        out.no_sale = true
        out.events.push({
          name: "auction.no_sale",
          data: {
            auction_id: current.id,
            seller_id: current.seller_id,
            reason: "second_chance_expired",
          },
        })
        out.notifications.push({
          type: "no_sale",
          scope_id: current.id,
          user_id: current.seller_id,
          role: "seller",
          email: sellerEmail,
          resource_type: "auction",
          data: { ...baseData, role: "seller", reason: "second_chance_expired" },
        })
        out.notifications.push({
          type: "no_sale",
          scope_id: current.id,
          user_id: secondChanceId,
          role: "customer",
          email: runnerUpEmail,
          resource_type: "auction",
          data: { ...baseData, role: "runner_up", reason: "second_chance_expired" },
        })
        return out
      }

      if (!secondChanceId && winnerDeadlineAt.getTime() <= nowMs) {
        const originalWinnerId = current.winner_customer_id
        if (!originalWinnerId) {
          const updatedRows = await exec(manager,
            `UPDATE auction
                SET status = 'no_sale', winner_customer_id = NULL,
                    winner_bid_id = NULL, second_chance_customer_id = NULL,
                    second_chance_expires_at = NULL, updated_at = now()
              WHERE id = $1 RETURNING *`,
            [current.id]
          )
          current = updatedRows[0]
          out.closed = true
          out.ended_status = "no_sale"
          out.no_sale = true
          out.events.push({
            name: "auction.no_sale",
            data: {
              auction_id: current.id,
              seller_id: current.seller_id,
              reason: "winner_missing",
            },
          })
          out.notifications.push({
            type: "no_sale",
            scope_id: current.id,
            user_id: current.seller_id,
            role: "seller",
            email: sellerEmail,
            resource_type: "auction",
            data: { ...baseData, role: "seller", reason: "winner_missing" },
          })
          return out
        }

        // Next highest distinct bidder (their highest bid), excluding the
        // original winner. Eligible only when they meet the reserve, if any.
        const runnerUpRows = await exec(manager,
          `SELECT customer_id, MAX(amount) AS max_amount,
                  MIN(created_at) AS first_bid_at
             FROM bid
            WHERE auction_id = $1 AND deleted_at IS NULL
              AND customer_id <> $2
            GROUP BY customer_id
            ORDER BY MAX(amount) DESC, MIN(created_at) ASC, customer_id ASC
            LIMIT 1`,
          [current.id, originalWinnerId]
        )
        const runnerUp = runnerUpRows[0]
        const reservePrice =
          current.reserve_price === null || current.reserve_price === undefined
            ? null
            : Number(current.reserve_price)
        const eligible =
          runnerUp &&
          (reservePrice === null || Number(runnerUp.max_amount) >= reservePrice)

        if (!eligible) {
          // No runner-up: no_sale, and the original winner is recorded as a
          // non-payer (repeat count is checked when they try to bid again).
          const updatedRows = await exec(manager,
            `UPDATE auction
                SET status = 'no_sale', winner_customer_id = NULL,
                    winner_bid_id = NULL, second_chance_customer_id = NULL,
                    second_chance_expires_at = NULL,
                    non_payer_customer_id = $2,
                    non_payer_at = $3, updated_at = now()
              WHERE id = $1 RETURNING *`,
            [current.id, originalWinnerId, now]
          )
          current = updatedRows[0]
          out.closed = true
          out.ended_status = "no_sale"
          out.no_sale = true
          out.events.push({
            name: "auction.no_sale",
            data: {
              auction_id: current.id,
              seller_id: current.seller_id,
              reason: "winner_did_not_pay_no_runner_up",
              non_payer_customer_id: originalWinnerId,
            },
          })
          out.notifications.push({
            type: "no_sale",
            scope_id: current.id,
            user_id: current.seller_id,
            role: "seller",
            email: sellerEmail,
            resource_type: "auction",
            data: {
              ...baseData,
              role: "seller",
              reason: "winner_did_not_pay_no_runner_up",
            },
          })
          return out
        }

        const runnerUpCustomerId = runnerUp.customer_id
        const runnerUpAmount = Number(runnerUp.max_amount)
        const secondDeadline = new Date(nowMs + WINNER_WINDOW_MS)
        const updatedRows = await exec(manager,
          `UPDATE auction
              SET non_payer_customer_id = $2,
                  non_payer_at = $3,
                  second_chance_customer_id = $4,
                  second_chance_expires_at = $5,
                  updated_at = now()
            WHERE id = $1 RETURNING *`,
          [
            current.id,
            originalWinnerId,
            now,
            runnerUpCustomerId,
            secondDeadline,
          ]
        )
        current = updatedRows[0]
        out.second_chance = true
        const runnerUpEmail = await getCustomerEmail(manager, runnerUpCustomerId)
        out.events.push({
          name: "auction.second_chance",
          data: {
            auction_id: current.id,
            seller_id: current.seller_id,
            runner_up_customer_id: runnerUpCustomerId,
            non_payer_customer_id: originalWinnerId,
            amount: runnerUpAmount,
            deadline: secondDeadline,
          },
        })
        out.notifications.push({
          type: "second_chance",
          scope_id: current.id,
          user_id: runnerUpCustomerId,
          role: "customer",
          email: runnerUpEmail,
          resource_type: "auction",
          data: {
            ...baseData,
            role: "runner_up",
            amount: runnerUpAmount,
            deadline: secondDeadline,
          },
        })
        out.notifications.push({
          type: "second_chance",
          scope_id: current.id,
          user_id: current.seller_id,
          role: "seller",
          email: sellerEmail,
          resource_type: "auction",
          data: {
            ...baseData,
            role: "seller",
            amount: runnerUpAmount,
            deadline: secondDeadline,
          },
        })
        return out
      }
    }

    return out
  }

  @InjectTransactionManager()
  async processTierLifecycle(
    input: { tier: number; now: Date },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<any> {
    const manager = sharedContext!.transactionManager as any
    const now = input.now instanceof Date ? input.now : new Date(input.now)
    return await reconcileTier(manager, Number(input.tier), now)
  }

  @InjectTransactionManager()
  async collectEndingSoonNotifications(
    input: { now: Date },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<NotificationRecord[]> {
    const manager = sharedContext!.transactionManager as any
    const now = input.now instanceof Date ? input.now : new Date(input.now)
    const windowEnd = new Date(now.getTime() + 60 * 60 * 1000)
    const rows = await exec(manager,
      `SELECT DISTINCT
              a.id AS auction_id,
              a.ends_at,
              a.product_id,
              p.title AS product_title,
              b.customer_id,
              c.email AS customer_email,
              (SELECT MAX(x.amount) FROM bid x
                WHERE x.auction_id = a.id AND x.deleted_at IS NULL) AS current_price
         FROM bid b
         JOIN auction a ON a.id = b.auction_id AND a.deleted_at IS NULL
         LEFT JOIN product p ON p.id = a.product_id
         LEFT JOIN customer c ON c.id = b.customer_id AND c.deleted_at IS NULL
        WHERE b.deleted_at IS NULL
          AND a.status = 'live'
          AND a.ends_at > $1
          AND a.ends_at <= $2
        ORDER BY a.id ASC, b.customer_id ASC`,
      [now, windowEnd]
    )
    const notifications: NotificationRecord[] = []
    for (const row of rows) {
      notifications.push({
        type: "ending_soon",
        scope_id: row.auction_id,
        user_id: row.customer_id,
        role: "customer",
        email: row.customer_email ?? null,
        resource_type: "auction",
        data: {
          product_title: row.product_title ?? null,
          auction_id: row.auction_id,
          amount: Number(row.current_price ?? 0),
          deadline: row.ends_at,
        },
      })
    }
    return notifications
  }

  async runAuctionJobs(input: { now?: Date } = {}): Promise<any> {
    const now = input.now ? new Date(input.now) : new Date()
    const manager = (this as any).baseRepository_.getFreshManager()
    const events: any[] = []
    const notifications: NotificationRecord[] = []
    const summary: any = {
      now: now.toISOString(),
      auctions_processed: 0,
      started: [] as string[],
      closed: [] as string[],
      winner_pending: [] as string[],
      reserve_not_met: [] as string[],
      no_sale: [] as string[],
      second_chance: [] as string[],
      tier_activated: [] as string[],
      tier_expired: [] as string[],
      tier_queued: [] as string[],
      events,
      notifications,
    }

    const candidateRows = await exec(manager,
      `SELECT id FROM auction
        WHERE deleted_at IS NULL AND (
          (status = 'scheduled' AND starts_at <= $1)
          OR (status = 'live' AND ends_at <= $1)
          OR (status = 'winner_pending' AND (
            (second_chance_customer_id IS NOT NULL
              AND second_chance_expires_at IS NOT NULL
              AND second_chance_expires_at <= $1)
            OR (second_chance_customer_id IS NULL
              AND COALESCE(winner_deadline_at, updated_at + interval '48 hours') <= $1)
          ))
        )
        ORDER BY id ASC`,
      [now]
    )

    for (const row of candidateRows) {
      try {
        const result = await this.processAuctionLifecycle({
          auction_id: row.id,
          now,
        })
        summary.auctions_processed += 1
        if (result?.started) summary.started.push(row.id)
        if (result?.closed) summary.closed.push(row.id)
        if (result?.ended_status === "winner_pending") {
          summary.winner_pending.push(row.id)
        } else if (result?.ended_status === "reserve_not_met") {
          summary.reserve_not_met.push(row.id)
        } else if (result?.ended_status === "no_sale") {
          summary.no_sale.push(row.id)
        }
        if (result?.second_chance) summary.second_chance.push(row.id)
        if (result?.events?.length) events.push(...result.events)
        if (result?.notifications?.length) {
          notifications.push(...result.notifications)
        }
      } catch (error: any) {
        // One bad auction must not block the rest of the run; its transaction
        // was rolled back by the decorator and the next minute retries it.
        summary.processing_errors = summary.processing_errors ?? []
        summary.processing_errors.push({
          auction_id: row.id,
          error: error?.message ?? String(error),
        })
      }
    }

    try {
      const endingSoon = await this.collectEndingSoonNotifications({ now })
      notifications.push(...endingSoon)
    } catch (error: any) {
      summary.processing_errors = summary.processing_errors ?? []
      summary.processing_errors.push({
        stage: "ending_soon",
        error: error?.message ?? String(error),
      })
    }

    for (const tier of TIER_VALUES) {
      try {
        const result = await this.processTierLifecycle({
          tier: Number(tier),
          now,
        })
        for (const p of result?.activated ?? []) {
          summary.tier_activated.push(p.id)
        }
        for (const p of result?.expired ?? []) {
          summary.tier_expired.push(p.id)
        }
        for (const p of result?.queued ?? []) {
          summary.tier_queued.push(p.id)
        }
        if (result?.events?.length) events.push(...result.events)
        if (result?.notifications?.length) {
          notifications.push(...result.notifications)
        }
      } catch (error: any) {
        summary.processing_errors = summary.processing_errors ?? []
        summary.processing_errors.push({
          stage: `tier_${tier}`,
          error: error?.message ?? String(error),
        })
      }
    }

    return summary
  }

  // -------------------------------------------------------------------------
  // Internal notification context helpers (used by event subscribers)
  // -------------------------------------------------------------------------

  @InjectTransactionManager()
  async getAuctionNotificationInfo(
    input: { auction_id: string },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<any> {
    const manager = sharedContext!.transactionManager as any
    const rows = await exec(manager,
      `SELECT * FROM auction WHERE id = $1 AND deleted_at IS NULL`,
      [input.auction_id]
    )
    if (!rows.length) return null
    const auction = rows[0]
    return {
      auction,
      product_title: await getProductTitle(manager, auction.product_id),
      seller_id: auction.seller_id,
      seller_email: await getSellerEmail(manager, auction.seller_id),
      winner_customer_id: effectiveWinnerCustomerId(auction),
      winner_deadline_at: auction.winner_deadline_at ?? null,
      second_chance_expires_at: auction.second_chance_expires_at ?? null,
    }
  }

  @InjectTransactionManager()
  async getCustomerEmail(
    input: { customer_id: string },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<string | null> {
    const manager = sharedContext!.transactionManager as any
    if (!isNonEmptyString(input.customer_id)) return null
    return await getCustomerEmail(manager, input.customer_id)
  }

  @InjectTransactionManager()
  async getTierPurchaseNotificationInfo(
    input: { tier_purchase_id: string },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<any> {
    const manager = sharedContext!.transactionManager as any
    const rows = await exec(manager,
      `SELECT * FROM tier_purchase WHERE id = $1 AND deleted_at IS NULL`,
      [input.tier_purchase_id]
    )
    if (!rows.length) return null
    const purchase = rows[0]
    return {
      tier_purchase: purchase,
      seller_email: await getSellerEmail(manager, purchase.seller_id),
    }
  }

  @InjectTransactionManager()
  async getDisputeNotificationInfo(
    input: { dispute_id: string },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<any> {
    const manager = sharedContext!.transactionManager as any
    const rows = await exec(manager,
      `SELECT * FROM dispute WHERE id = $1 AND deleted_at IS NULL`,
      [input.dispute_id]
    )
    if (!rows.length) return null
    const dispute = rows[0]
    const auctionRows = await exec(manager,
      `SELECT * FROM auction WHERE id = $1 AND deleted_at IS NULL`,
      [dispute.auction_id]
    )
    const auction = auctionRows[0] ?? null
    const winnerCustomerId = auction ? effectiveWinnerCustomerId(auction) : null
    return {
      dispute,
      auction,
      product_title: auction
        ? await getProductTitle(manager, auction.product_id)
        : null,
      seller_id: auction?.seller_id ?? null,
      seller_email: auction
        ? await getSellerEmail(manager, auction.seller_id)
        : null,
      winner_customer_id: winnerCustomerId,
      winner_email: winnerCustomerId
        ? await getCustomerEmail(manager, winnerCustomerId)
        : null,
    }
  }

  // -------------------------------------------------------------------------
  // Ledger (read-only)
  // -------------------------------------------------------------------------

  @InjectTransactionManager()
  async listLedger(
    input: {
      type?: string
      status?: string
      actor_type?: string
      actor_id?: string
      actor?: string
      source_type?: string
      source_id?: string
      from?: any
      to?: any
      date_from?: any
      date_to?: any
      limit?: any
      offset?: any
    },
    @MedusaContext() sharedContext?: Context<any>
  ): Promise<{ ledger_entries: any[]; count: number; limit: number; offset: number }> {
    const manager = sharedContext!.transactionManager as any
    const { limit, offset } = parsePagination({
      limit: input.limit,
      offset: input.offset,
    })
    const params: any[] = []
    const clauses: string[] = ["deleted_at IS NULL"]

    if (input.type !== undefined && input.type !== "") {
      const type = validateEnumValue(
        input.type,
        LEDGER_ENTRY_TYPES,
        "invalid_ledger_type",
        "type"
      )
      params.push(type)
      clauses.push(`type = $${params.length}`)
    }
    if (input.status !== undefined && input.status !== "") {
      const status = validateEnumValue(
        input.status,
        LEDGER_ENTRY_STATUSES,
        "invalid_ledger_status",
        "status"
      )
      params.push(status)
      clauses.push(`status = $${params.length}`)
    }
    if (input.actor_type !== undefined && input.actor_type !== "") {
      const actorType = validateEnumValue(
        input.actor_type,
        LEDGER_ACTOR_TYPES,
        "invalid_actor_type",
        "actor_type"
      )
      params.push(actorType)
      clauses.push(`actor_type = $${params.length}`)
    }
    const actorId = input.actor_id ?? input.actor
    if (actorId !== undefined && actorId !== "") {
      params.push(String(actorId))
      clauses.push(`actor_id = $${params.length}`)
    }
    if (input.source_type !== undefined && input.source_type !== "") {
      const sourceType = validateEnumValue(
        input.source_type,
        LEDGER_SOURCE_TYPES,
        "invalid_source_type",
        "source_type"
      )
      params.push(sourceType)
      clauses.push(`source_type = $${params.length}`)
    }
    if (input.source_id !== undefined && input.source_id !== "") {
      params.push(String(input.source_id))
      clauses.push(`source_id = $${params.length}`)
    }
    const fromDate = parseOptionalDate(input.from ?? input.date_from, "from")
    const toDate = parseOptionalDate(input.to ?? input.date_to, "to")
    if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
      throw badRequest("invalid_date_range", "from must be before or equal to to")
    }
    if (fromDate) {
      params.push(fromDate)
      clauses.push(`created_at >= $${params.length}`)
    }
    if (toDate) {
      params.push(toDate)
      clauses.push(`created_at <= $${params.length}`)
    }

    const where = clauses.join(" AND ")
    const countRows = await exec(manager,
      `SELECT COUNT(*)::int AS count FROM ledger_entry WHERE ${where}`,
      params
    )
    const rows = await exec(manager,
      `SELECT * FROM ledger_entry
        WHERE ${where}
        ORDER BY created_at DESC, id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    )
    return {
      ledger_entries: rows,
      count: Number(countRows[0]?.count ?? 0),
      limit,
      offset,
    }
  }
}

export default AuctionModuleService
