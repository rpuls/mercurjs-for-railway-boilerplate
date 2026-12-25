import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  dispatchAuctionNotificationsForRequest,
  emitAuctionEvents,
  getAuctionService,
  getAuthActor,
} from "../../../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const admin_id = getAuthActor(req)?.actor_id ?? "admin"
  const service = getAuctionService(req)

  const result = await service.revokeTierPurchase({
    purchase_id: req.params.id,
    admin_id,
  })

  await dispatchAuctionNotificationsForRequest(req, result.tier_notifications)
  await emitAuctionEvents(req, result.tier_events)

  res.json({
    tier_purchase: result.tier_purchase,
    ledger_entry: result.ledger_entry,
  })
}
