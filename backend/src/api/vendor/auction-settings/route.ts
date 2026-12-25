import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAuctionService, requireVendorSeller } from "../../utils"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  await requireVendorSeller(req)
  const service = getAuctionService(req)
  const result = await service.getVendorAuctionSettings()
  res.json(result)
}
