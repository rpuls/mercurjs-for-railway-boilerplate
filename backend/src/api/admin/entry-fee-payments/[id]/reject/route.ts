import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { emitAuctionEvent, getAuctionService, getAuthActor } from "../../../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const admin_id = getAuthActor(req)?.actor_id ?? "admin"
  const body = (req.body ?? {}) as any
  const service = getAuctionService(req)

  const result = await service.rejectEntryFee({
    payment_id: req.params.id,
    admin_id,
    reason: body.reason,
  })

  await emitAuctionEvent(req, "entry_fee.rejected", {
    entry_fee_payment_id: result.entry_fee_payment.id,
    auction_id: result.entry_fee_payment.auction_id,
    customer_id: result.entry_fee_payment.customer_id,
    amount: Number(result.entry_fee_payment.amount),
    vat_amount: Number(result.entry_fee_payment.vat_amount),
    reason: result.entry_fee_payment.refund_reason ?? null,
    rejected_by: admin_id,
  })

  res.json({ entry_fee_payment: result.entry_fee_payment })
}
