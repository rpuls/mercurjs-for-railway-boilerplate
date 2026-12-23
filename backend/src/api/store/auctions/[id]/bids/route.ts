import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  emitAuctionEvent,
  getAuctionService,
  requireCustomerActor,
} from "../../../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { customer_id } = requireCustomerActor(req)
  const body = (req.body ?? {}) as any
  const service = getAuctionService(req)

  const result = await service.placeBid({
    auction_id: req.params.id,
    customer_id,
    amount: body.amount,
    idempotency_key: body.idempotency_key,
  })

  if (!result.idempotent) {
    await emitAuctionEvent(req, "auction.bid_placed", {
      auction_id: result.auction_id,
      bid_id: result.bid.id,
      customer_id,
      amount: Number(result.bid.amount),
      current_price: result.current_price,
      ends_at: result.ends_at,
      previous_highest_bidder_id: result.previous_highest_bidder_id ?? null,
    })

    if (result.extended) {
      await emitAuctionEvent(req, "auction.extended", {
        auction_id: result.auction_id,
        bid_id: result.bid.id,
        previous_ends_at: result.previous_ends_at,
        ends_at: result.ends_at,
        extension_seconds_used: result.extension_seconds_used,
      })
    }
  }

  res.status(201).json({
    bid: result.bid,
    current_price: result.current_price,
    ends_at: result.ends_at,
    bid_count: result.bid_count,
    extended: result.extended,
    idempotent: Boolean(result.idempotent),
  })
}