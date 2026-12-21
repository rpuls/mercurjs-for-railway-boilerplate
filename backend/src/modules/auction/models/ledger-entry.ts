import { model } from "@medusajs/framework/utils"

export const LedgerEntryType = {
  ENTRY_FEE: "entry_fee",
  TIER_FEE: "tier_fee",
  LISTING_FEE: "listing_fee",
  REFUND: "refund",
} as const

export const LedgerEntryStatus = {
  PENDING: "pending",
  CONFIRMED: "confirmed",
  REFUNDED: "refunded",
  WAIVED: "waived",
} as const

export const LedgerActorType = {
  CUSTOMER: "customer",
  SELLER: "seller",
  ADMIN: "admin",
} as const

export const LedgerSourceType = {
  ENTRY_FEE_PAYMENT: "entry_fee_payment",
  TIER_PURCHASE: "tier_purchase",
  MANUAL: "manual",
} as const

export const LedgerEntry = model.define("ledger_entry", {
  id: model.id({ prefix: "led" }).primaryKey(),
  type: model.enum(Object.values(LedgerEntryType)).index(),
  amount: model.number(),
  vat_amount: model.number(),
  status: model.enum(Object.values(LedgerEntryStatus)).index(),
  actor_type: model.enum(Object.values(LedgerActorType)).index(),
  actor_id: model.text().index(),
  source_type: model.enum(Object.values(LedgerSourceType)).index(),
  source_id: model.text().index(),
  transfer_reference: model.text().nullable(),
  note: model.text().nullable(),
})

export default LedgerEntry
