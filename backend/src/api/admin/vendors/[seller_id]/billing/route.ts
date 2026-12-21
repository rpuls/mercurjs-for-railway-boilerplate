import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAuctionService } from "../../../../utils"

export async function PUT(req: MedusaRequest, res: MedusaResponse) {
  const body = (req.body ?? {}) as any
  const service = getAuctionService(req)

  const result = await service.upsertVendorBillingProfile({
    seller_id: req.params.seller_id,
    base_listing_free: body.base_listing_free,
  })

  res.json(result)
}