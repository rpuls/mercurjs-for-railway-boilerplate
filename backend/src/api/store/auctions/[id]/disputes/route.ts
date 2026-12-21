import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  emitAuctionEvent,
  getAuctionService,
  getAuthActor,
  requireVendorSeller,
} from "../../../../utils"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const actor = getAuthActor(req)
  const body = (req.body ?? {}) as any
  const service = getAuctionService(req)

  let actorType: "customer" | "seller" = "customer"
  let sellerId: string | undefined

  if (actor?.actor_type === "seller") {
    actorType = "seller"
    sellerId = (await requireVendorSeller(req)).seller_id
  }

  const result = await service.openDispute({
    auction_id: req.params.id,
    actor_type: actorType,
    actor_id: actor?.actor_id ?? "",
    seller_id: sellerId,
    reason: body.reason,
    evidence_text: body.evidence_text,
    file_refs: body.file_refs,
  })

  await emitAuctionEvent(req, "dispute.opened", {
    dispute_id: result.dispute.id,
    auction_id: result.auction_id,
    opened_by: result.opened_by,
    actor_type: result.actor_type,
    actor_id: result.actor_id,
  })

  res.status(201).json({ dispute: result.dispute })
}