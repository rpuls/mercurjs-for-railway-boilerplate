import { model } from "@medusajs/framework/utils"

export const Bid = model.define("bid", {
  id: model.id({ prefix: "bid" }).primaryKey(),
  auction_id: model.text().index(),
  customer_id: model.text().index(),
  amount: model.number(),
  idempotency_key: model.text().unique(),
})

export default Bid
