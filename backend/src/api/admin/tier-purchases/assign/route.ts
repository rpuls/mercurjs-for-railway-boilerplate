import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAuctionService, getAuthActor } from "../../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const admin_id = getAuthActor(req)?.actor_id ?? "admin"
  const body = (req.body ?? {}) as any
  const service = getAuctionService(req)

  const result = await service.assignTierPurchase({
    admin_id,
    seller_id: body.seller_id,
    product_id: body.product_id,
    auction_id: body.auction_id,
    tier: body.tier,
    duration_kind: body.duration_kind,
    transfer_reference: body.transfer_reference,
  })

  res.status(201).json({
    tier_purchase: result.tier_purchase,
    ledger_entry: result.ledger_entry,
  })
}
