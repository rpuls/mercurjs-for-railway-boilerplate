import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAuctionService } from "../../utils"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const service = getAuctionService(req)
  const result = await service.listEntryFeeQueue({
    status: req.query.status as string | undefined,
    auction_id: req.query.auction_id as string | undefined,
    limit: req.query.limit,
    offset: req.query.offset,
  })
  res.json(result)
}
