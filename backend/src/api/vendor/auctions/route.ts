import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  emitAuctionEvent,
  getAuctionService,
  requireVendorSeller,
} from "../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { seller_id } = await requireVendorSeller(req)
  const body = (req.body ?? {}) as any
  const service = getAuctionService(req)

  const result = await service.createAuction({
    seller_id,
    product_id: body.product_id,
    starting_price: body.starting_price,
    reserve_price: body.reserve_price,
    buy_now_price: body.buy_now_price,
    increment_mode: body.increment_mode,
    custom_increment: body.custom_increment,
    entry_fee: body.entry_fee,
    starts_at: body.starts_at,
    duration_days: body.duration_days,
    anti_sniping_enabled: body.anti_sniping_enabled,
    payment_arrangement: body.payment_arrangement,
    shipping_fee: body.shipping_fee,
  })

  await emitAuctionEvent(req, "auction.created", {
    auction_id: result.auction.id,
    product_id: result.auction.product_id,
    seller_id,
    status: result.auction.status,
    starting_price: Number(result.auction.starting_price),
    entry_fee: Number(result.auction.entry_fee),
    starts_at: result.auction.starts_at,
    ends_at: result.auction.ends_at,
  })

  res.status(201).json({ auction: result.auction })
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const { seller_id } = await requireVendorSeller(req)
  const service = getAuctionService(req)
  const result = await service.listVendorAuctions({
    seller_id,
    status: req.query.status as string | undefined,
    limit: req.query.limit,
    offset: req.query.offset,
  })
  res.json(result)
}