import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAuctionService, requireVendorSeller } from "../../../utils"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const { seller_id } = await requireVendorSeller(req)
  const service = getAuctionService(req)
  const result = await service.getVendorAuction({
    seller_id,
    auction_id: req.params.id,
  })
  res.json(result)
}