import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAuctionService, requireCustomerActor } from "../../../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { customer_id } = requireCustomerActor(req)
  const service = getAuctionService(req)

  const result = await service.buyerConfirmReceipt({
    auction_id: req.params.id,
    customer_id,
  })

  res.json({ auction: result.auction })
}
