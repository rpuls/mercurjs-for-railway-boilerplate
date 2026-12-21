import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAuctionService, getAuthActor } from "../../../utils"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const service = getAuctionService(req)
  const actor = getAuthActor(req)
  const customer_id =
    actor && actor.actor_type === "customer" ? actor.actor_id : undefined

  const result = await service.getStoreAuctionDetail({
    auction_id: req.params.id,
    customer_id,
  })
  res.json(result)
}