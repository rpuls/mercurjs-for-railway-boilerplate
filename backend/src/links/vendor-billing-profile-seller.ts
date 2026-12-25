import SellerModule from "@mercurjs/b2c-core/modules/seller"
import { defineLink } from "@medusajs/framework/utils"
import AuctionModule from "../modules/auction"

export default defineLink(
  SellerModule.linkable.seller,
  AuctionModule.linkable.vendorBillingProfile
)
