import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  emitAuctionEvent,
  getAuctionService,
  requireCustomerActor,
} from "../../../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { customer_id } = requireCustomerActor(req)
  const service = getAuctionService(req)

  const result = await service.buyNow({
    auction_id: req.params.id,
    customer_id,
  })

  await emitAuctionEvent(req, "auction.buy_now", {
    auction_id: result.auction_id,
    bid_id: result.bid.id,
    customer_id,
    amount: result.current_price,
    seller_id: result.auction.seller_id,
  })

  res.status(201).json({
    bid: result.bid,
    auction: result.auction,
    current_price: result.current_price,
    ends_at: result.ends_at,
    status: result.status,
  })
}