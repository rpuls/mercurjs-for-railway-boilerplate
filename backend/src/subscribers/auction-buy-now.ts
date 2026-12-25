import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  dispatchAuctionNotifications,
  type NotificationRecord,
} from "../modules/auction/notifications"

export default async function auctionBuyNowHandler({
  event,
  container,
}: SubscriberArgs<{
  auction_id: string
  bid_id: string
  customer_id: string
  amount: number
  seller_id?: string
}>) {
  try {
    const data = event.data
    if (!data?.auction_id || !data.customer_id) return
    const service = container.resolve<any>("auction")
    const info = await service.getAuctionNotificationInfo({
      auction_id: data.auction_id,
    })
    if (!info) return
    const amount = Number(data.amount ?? 0)
    const winnerEmail = await service.getCustomerEmail({
      customer_id: data.customer_id,
    })
    const records: NotificationRecord[] = [
      {
        type: "won",
        scope_id: data.auction_id,
        user_id: data.customer_id,
        role: "customer",
        email: winnerEmail,
        resource_type: "auction",
        data: {
          auction_id: data.auction_id,
          product_title: info.product_title,
          amount,
          deadline: info.winner_deadline_at,
          role: "winner",
        },
      },
      {
        type: "won",
        scope_id: data.auction_id,
        user_id: info.seller_id,
        role: "seller",
        email: info.seller_email,
        resource_type: "auction",
        data: {
          auction_id: data.auction_id,
          product_title: info.product_title,
          amount,
          deadline: info.winner_deadline_at,
          role: "seller",
        },
      },
    ]
    await dispatchAuctionNotifications(container, records)
  } catch (error: any) {
    const logger = container.resolve<any>(ContainerRegistrationKeys.LOGGER)
    logger.error(`auction.buy_now subscriber failed: ${error?.message ?? error}`)
  }
}

export const config: SubscriberConfig = {
  event: "auction.buy_now",
}
