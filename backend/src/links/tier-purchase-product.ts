import ProductModule from "@medusajs/medusa/product"
import { defineLink } from "@medusajs/framework/utils"
import AuctionModule from "../modules/auction"

export default defineLink(ProductModule.linkable.product, {
  linkable: AuctionModule.linkable.tierPurchase,
  isList: true,
})
