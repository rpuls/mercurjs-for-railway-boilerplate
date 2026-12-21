import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  getAuctionService,
  getAuthActor,
  requireVendorSeller,
} from "../../../../utils"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const actor = getAuthActor(req)
  const service = getAuctionService(req)

  if (actor?.actor_type === "seller") {
    const { seller_id } = await requireVendorSeller(req)
    const result = await service.getWinnerContact({
      auction_id: req.params.id,
      actor_type: "seller",
      actor_id: actor.actor_id,
      seller_id,
    })
    return res.json(result)
  }

  const result = await service.getWinnerContact({
    auction_id: req.params.id,
    actor_type: "customer",
    actor_id: actor?.actor_id ?? "",
  })
  res.json(result)
}