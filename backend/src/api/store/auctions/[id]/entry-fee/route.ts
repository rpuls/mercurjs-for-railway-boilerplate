import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  emitAuctionEvent,
  getAuctionService,
  requireCustomerActor,
} from "../../../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { customer_id } = requireCustomerActor(req)
  const body = (req.body ?? {}) as any
  const service = getAuctionService(req)

  const result = await service.requestEntryFee({
    auction_id: req.params.id,
    customer_id,
    transfer_reference: body.transfer_reference,
  })

  if (result.created) {
    await emitAuctionEvent(req, "entry_fee.requested", {
      auction_id: req.params.id,
      entry_fee_payment_id: result.entry_fee_payment.id,
      customer_id,
      amount: Number(result.entry_fee_payment.amount),
      vat_amount: Number(result.entry_fee_payment.vat_amount),
      transfer_reference: result.entry_fee_payment.transfer_reference,
    })
  }

  res.status(result.created ? 201 : 200).json({
    entry_fee_payment: result.entry_fee_payment,
    created: result.created,
  })
}