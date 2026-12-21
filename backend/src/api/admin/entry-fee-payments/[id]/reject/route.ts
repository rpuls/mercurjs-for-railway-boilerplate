import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAuctionService, getAuthActor } from "../../../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const admin_id = getAuthActor(req)?.actor_id ?? "admin"
  const body = (req.body ?? {}) as any
  const service = getAuctionService(req)

  const result = await service.rejectEntryFee({
    payment_id: req.params.id,
    admin_id,
    reason: body.reason,
  })

  res.json({ entry_fee_payment: result.entry_fee_payment })
}