import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { emitAuctionEvent, getAuctionService, getAuthActor } from "../../../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const admin_id = getAuthActor(req)?.actor_id ?? "admin"
  const service = getAuctionService(req)

  const result = await service.confirmTierPurchasePayment({
    purchase_id: req.params.id,
    admin_id,
  })

  await emitAuctionEvent(req, "tier.payment_confirmed", {
    tier_purchase_id: result.tier_purchase.id,
    seller_id: result.tier_purchase.seller_id,
    tier: Number(result.tier_purchase.tier),
    duration_kind: result.tier_purchase.duration_kind,
    amount: Number(result.tier_purchase.price),
    vat_amount: Number(result.ledger_entry.vat_amount),
    confirmed_by: admin_id,
  })

  res.json({
    tier_purchase: result.tier_purchase,
    ledger_entry: result.ledger_entry,
  })
}