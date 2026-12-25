import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAuctionService, requireVendorSeller } from "../../../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { seller_id } = await requireVendorSeller(req)
  const service = getAuctionService(req)

  const result = await service.confirmReceipt({
    seller_id,
    auction_id: req.params.id,
  })

  res.json({ auction: result.auction })
}