import { model } from "@medusajs/framework/utils"

export const TierPurchaseTier = {
  TIER_1: 1,
  TIER_2: 2,
  TIER_3: 3,
} as const

export const TierPurchaseDurationKind = {
  PER_AUCTION: "per_auction",
  H24: "24h",
  H72: "72h",
  D7: "7d",
} as const

export const TierPurchaseStatus = {
  REQUESTED: "requested",
  PAID_CONFIRMED: "paid_confirmed",
  ACTIVE: "active",
  QUEUED: "queued",
  EXPIRED: "expired",
  REVOKED: "revoked",
  REFUNDED: "refunded",
} as const

export const TierPurchaseAssignedBy = {
  VENDOR: "vendor",
  OWNER: "owner",
} as const

export const TierPurchase = model.define("tier_purchase", {
  id: model.id({ prefix: "tpur" }).primaryKey(),
  seller_id: model.text().index(),
  product_id: model.text().index().nullable(),
  auction_id: model.text().index().nullable(),
  tier: model.number(),
  // Modeled as text because DML enum values cannot start with a digit
  // (Medusa's GraphQL schema generator rejects "24h", "72h", "7d").
  // Allowed values: Object.values(TierPurchaseDurationKind).
  duration_kind: model.text(),
  price: model.number(),
  status: model
    .enum(Object.values(TierPurchaseStatus))
    .default(TierPurchaseStatus.REQUESTED),
  starts_at: model.dateTime().nullable(),
  ends_at: model.dateTime().nullable(),
  queue_position: model.number().nullable(),
  assigned_by: model.enum(Object.values(TierPurchaseAssignedBy)),
  transfer_reference: model.text().nullable(),
  confirmed_by: model.text().nullable(),
})

export default TierPurchase
