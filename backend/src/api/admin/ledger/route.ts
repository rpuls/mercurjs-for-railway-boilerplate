import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAuctionService } from "../../utils"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const service = getAuctionService(req)
  const result = await service.listLedger({
    type: req.query.type as string | undefined,
    status: req.query.status as string | undefined,
    actor_type: req.query.actor_type as string | undefined,
    actor_id: req.query.actor_id as string | undefined,
    actor: req.query.actor as string | undefined,
    source_type: req.query.source_type as string | undefined,
    source_id: req.query.source_id as string | undefined,
    from: req.query.from,
    to: req.query.to,
    date_from: req.query.date_from,
    date_to: req.query.date_to,
    limit: req.query.limit,
    offset: req.query.offset,
  })
  res.json(result)
}