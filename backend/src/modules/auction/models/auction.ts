import { model } from "@medusajs/framework/utils"

export const AuctionStatus = {
  DRAFT: "draft",
  SCHEDULED: "scheduled",
  LIVE: "live",
  ENDED: "ended",
  WINNER_PENDING: "winner_pending",
  WINNER_CONFIRMED: "winner_confirmed",
  SHIPPED: "shipped",
  COMPLETED: "completed",
  NO_SALE: "no_sale",
  RESERVE_NOT_MET: "reserve_not_met",
  CANCELLED: "cancelled",
} as const

export const IncrementMode = {
  TIERED: "tiered",
  CUSTOM: "custom",
} as const

export const PaymentArrangement = {
  PREPAID: "prepaid",
  COD: "cod",
  EITHER: "either",
} as const

export const Auction = model.define("auction", {
  id: model.id({ prefix: "auc" }).primaryKey(),
  product_id: model.text().index(),
  seller_id: model.text().index(),
  status: model
    .enum(Object.values(AuctionStatus))
    .default(AuctionStatus.DRAFT),
  starting_price: model.number(),
  reserve_price: model.number().nullable(),
  buy_now_price: model.number().nullable(),
  increment_mode: model
    .enum(Object.values(IncrementMode))
    .default(IncrementMode.TIERED),
  custom_increment: model.number().nullable(),
  entry_fee: model.number(),
  starts_at: model.dateTime(),
  ends_at: model.dateTime(),
  original_ends_at: model.dateTime(),
  extension_seconds_used: model.number().default(0),
  anti_sniping_enabled: model.boolean().default(true),
  payment_arrangement: model.enum(Object.values(PaymentArrangement)),
  shipping_fee: model.number().nullable(),
  winner_customer_id: model.text().index().nullable(),
  winner_bid_id: model.text().nullable(),
  winner_deadline_at: model.dateTime().nullable(),
  non_payer_customer_id: model.text().index().nullable(),
  non_payer_at: model.dateTime().nullable(),
  second_chance_customer_id: model.text().nullable(),
  second_chance_expires_at: model.dateTime().nullable(),
  shipped_at: model.dateTime().nullable(),
})

export default Auction
