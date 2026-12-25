import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  dispatchAuctionNotificationsForRequest,
  emitAuctionEvent,
  emitAuctionEvents,
  getAuctionService,
  getAuthActor,
} from "../../../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const admin_id = getAuthActor(req)?.actor_id ?? "admin"
  const service = getAuctionService(req)

  const result = await service.cancelAuction({
    auction_id: req.params.id,
    actor_type: "admin",
    actor_id: admin_id,
  })

  await dispatchAuctionNotificationsForRequest(req, result.tier_notifications)
  await emitAuctionEvent(req, "auction.cancelled", {
    auction_id: result.auction.id,
    seller_id: result.seller_id,
    cancelled_by: "admin",
    actor_id: admin_id,
    refunded_count: result.refunded_count,
    refunded_total: result.refunded_total,
  })
  await emitAuctionEvents(req, result.tier_events)

  res.json({
    auction: result.auction,
    refunded_entry_fees: result.refunded_entry_fees,
    refunded_count: result.refunded_count,
    refunded_total: result.refunded_total,
  })
}
