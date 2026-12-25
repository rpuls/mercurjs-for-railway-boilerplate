import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  dispatchAuctionNotifications,
  type NotificationRecord,
} from "../modules/auction/notifications"

export default async function auctionBidPlacedHandler({
  event,
  container,
}: SubscriberArgs<{
  auction_id: string
  bid_id: string
  customer_id: string
  amount: number
  previous_highest_bidder_id?: string | null
}>) {
  try {
    const data = event.data
    const previousBidderId = data?.previous_highest_bidder_id
    if (!data?.auction_id || !previousBidderId || previousBidderId === data.customer_id) {
      return
    }
    const service = container.resolve<any>("auction")
    const info = await service.getAuctionNotificationInfo({
      auction_id: data.auction_id,
    })
    if (!info) return
    const email = await service.getCustomerEmail({ customer_id: previousBidderId })
    const record: NotificationRecord = {
      type: "outbid",
      scope_id: data.auction_id,
      user_id: previousBidderId,
      role: "customer",
      email,
      resource_type: "auction",
      data: {
        auction_id: data.auction_id,
        product_title: info.product_title,
        amount: Number(data.amount),
        role: "previous_highest",
      },
    }
    await dispatchAuctionNotifications(container, [record])
  } catch (error: any) {
    const logger = container.resolve<any>(ContainerRegistrationKeys.LOGGER)
    logger.error(
      `auction.bid_placed subscriber failed: ${error?.message ?? error}`
    )
  }
}

export const config: SubscriberConfig = {
  event: "auction.bid_placed",
}
