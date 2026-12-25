import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAuctionService } from "../../utils"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const service = getAuctionService(req)
  const settings = await service.getPlatformSettings()
  res.json({ settings })
}

export async function PUT(req: MedusaRequest, res: MedusaResponse) {
  const body = (req.body ?? {}) as any
  const updates =
    body && typeof body === "object" && body.settings && typeof body.settings === "object"
      ? body.settings
      : body

  const service = getAuctionService(req)
  const settings = await service.setPlatformSettings(updates ?? {})
  res.json({ settings })
}
