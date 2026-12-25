import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { emitAuctionEvent, getAuctionService, getAuthActor } from "../../../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const admin_id = getAuthActor(req)?.actor_id ?? "admin"
  const body = (req.body ?? {}) as any
  const service = getAuctionService(req)

  const result = await service.decideDispute({
    dispute_id: req.params.id,
    admin_id,
    decision: body.decision,
    note: body.note,
  })

  await emitAuctionEvent(req, "dispute.decided", {
    dispute_id: result.dispute.id,
    auction_id: result.dispute.auction_id,
    decision: result.decision,
    decided_by: admin_id,
    refund_amount: result.refund_amount,
    vat_amount: result.vat_amount,
    refund_due_at: result.dispute.refund_due_at ?? null,
  })

  res.json({
    dispute: result.dispute,
    refunded_entry_fee_payment: result.refunded_entry_fee_payment,
    ledger_entry: result.ledger_entry,
    refund_amount: result.refund_amount,
    vat_amount: result.vat_amount,
  })
}