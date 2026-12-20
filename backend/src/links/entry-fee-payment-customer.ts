import CustomerModule from "@medusajs/medusa/customer"
import { defineLink } from "@medusajs/framework/utils"
import AuctionModule from "../modules/auction"

export default defineLink(CustomerModule.linkable.customer, {
  linkable: AuctionModule.linkable.entryFeePayment,
  isList: true,
})
