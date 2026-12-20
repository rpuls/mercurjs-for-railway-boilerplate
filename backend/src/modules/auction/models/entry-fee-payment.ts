import { model } from "@medusajs/framework/utils"

export const EntryFeePaymentStatus = {
  PENDING_CONFIRMATION: "pending_confirmation",
  CONFIRMED: "confirmed",
  REFUNDED: "refunded",
  WAIVED: "waived",
} as const

export const EntryFeePayment = model.define("entry_fee_payment", {
  id: model.id({ prefix: "efp" }).primaryKey(),
  auction_id: model.text().index(),
  customer_id: model.text().index(),
  amount: model.number(),
  vat_amount: model.number(),
  status: model
    .enum(Object.values(EntryFeePaymentStatus))
    .default(EntryFeePaymentStatus.PENDING_CONFIRMATION),
  transfer_reference: model.text().nullable(),
  confirmed_by: model.text().nullable(),
  confirmed_at: model.dateTime().nullable(),
  refund_reason: model.text().nullable(),
})

export default EntryFeePayment
