import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  emitAuctionEvent,
  getAuctionService,
  requireVendorSeller,
} from "../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { seller_id } = await requireVendorSeller(req)
  const body = (req.body ?? {}) as any
  const service = getAuctionService(req)

  const result = await service.requestTierPurchase({
    seller_id,
    product_id: body.product_id,
    auction_id: body.auction_id,
    tier: body.tier,
    duration_kind: body.duration_kind,
    transfer_reference: body.transfer_reference,
  })

  await emitAuctionEvent(req, "tier.requested", {
    tier_purchase_id: result.tier_purchase.id,
    seller_id,
    product_id: result.tier_purchase.product_id,
    auction_id: result.tier_purchase.auction_id,
    tier: Number(result.tier_purchase.tier),
    duration_kind: result.tier_purchase.duration_kind,
    amount: Number(result.tier_purchase.price),
  })

  res.status(201).json(result)
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const { seller_id } = await requireVendorSeller(req)
  const service = getAuctionService(req)
  const result = await service.listTierPurchaseRequests({
    seller_id,
    status: req.query.status as string | undefined,
    limit: req.query.limit,
    offset: req.query.offset,
  })
  res.json(result)
}
