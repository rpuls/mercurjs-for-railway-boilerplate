import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAuctionService } from "../../utils"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const service = getAuctionService(req)
  const result = await service.listStoreAuctions({
    limit: req.query.limit,
    offset: req.query.offset,
  })
  res.json(result)
}