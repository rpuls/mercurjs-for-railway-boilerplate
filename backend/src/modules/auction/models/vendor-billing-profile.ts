import { model } from "@medusajs/framework/utils"

export const VendorBillingProfile = model.define("vendor_billing_profile", {
  id: model.id({ prefix: "vbp" }).primaryKey(),
  seller_id: model.text().unique(),
  base_listing_free: model.boolean().default(false),
})

export default VendorBillingProfile
