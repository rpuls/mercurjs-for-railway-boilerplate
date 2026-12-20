import { model } from "@medusajs/framework/utils"

export const DisputeOpenedBy = {
  BUYER: "buyer",
  VENDOR: "vendor",
} as const

export const DisputeStatus = {
  OPEN: "open",
  UPHELD: "upheld",
  REJECTED: "rejected",
  RESOLVED: "resolved",
} as const

export const Dispute = model.define("dispute", {
  id: model.id({ prefix: "disp" }).primaryKey(),
  auction_id: model.text().index(),
  opened_by: model.enum(Object.values(DisputeOpenedBy)),
  reason: model.text(),
  // JSON object: { text: string, file_refs: string[] }
  evidence: model.json().nullable(),
  status: model.enum(Object.values(DisputeStatus)).default(DisputeStatus.OPEN),
  decided_by: model.text().nullable(),
  decision_note: model.text().nullable(),
  refund_due_at: model.dateTime().nullable(),
  resolved_at: model.dateTime().nullable(),
})

export default Dispute
