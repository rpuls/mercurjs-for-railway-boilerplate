import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAuctionService, requireCustomerActor } from "../../../../utils"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const { customer_id } = requireCustomerActor(req)
  const service = getAuctionService(req)
  const result = await service.listMyEntryFees({
    customer_id,
    limit: req.query.limit,
    offset: req.query.offset,
  })
  res.json(result)
}