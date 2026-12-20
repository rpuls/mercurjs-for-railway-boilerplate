import { MedusaService } from "@medusajs/framework/utils"
import {
  Auction,
  Bid,
  Dispute,
  EntryFeePayment,
  PlatformSetting,
  TierPurchase,
  VendorBillingProfile,
} from "./models"

class AuctionModuleService extends MedusaService({
  Auction,
  Bid,
  EntryFeePayment,
  TierPurchase,
  PlatformSetting,
  VendorBillingProfile,
  Dispute,
}) {}

export default AuctionModuleService
