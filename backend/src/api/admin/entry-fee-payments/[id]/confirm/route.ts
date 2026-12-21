import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { emitAuctionEvent, getAuctionService, getAuthActor } from "../../../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const admin_id = getAuthActor(req)?.actor_id ?? "admin"
  const service = getAuctionService(req)

  const result = await service.confirmEntryFee({
    payment_id: req.params.id,
    admin_id,
  })

  await emitAuctionEvent(req, "entry_fee.confirmed", {
    entry_fee_payment_id: result.entry_fee_payment.id,
    auction_id: result.entry_fee_payment.auction_id,
    customer_id: result.entry_fee_payment.customer_id,
    amount: Number(result.entry_fee_payment.amount),
    vat_amount: Number(result.entry_fee_payment.vat_amount),
    confirmed_by: admin_id,
  })

  res.json({ entry_fee_payment: result.entry_fee_payment })
}