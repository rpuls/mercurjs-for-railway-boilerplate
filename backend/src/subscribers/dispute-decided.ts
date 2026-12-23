import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  dispatchAuctionNotifications,
  type NotificationRecord,
} from "../modules/auction/notifications"

export default async function disputeDecidedHandler({
  event,
  container,
}: SubscriberArgs<{
  dispute_id: string
  auction_id: string
  decision?: string
  note?: string | null
}>) {
  try {
    const data = event.data
    if (!data?.dispute_id) return
    const service = container.resolve<any>("auction")
    const info = await service.getDisputeNotificationInfo({
      dispute_id: data.dispute_id,
    })
    if (!info) return
    const auctionId = data.auction_id ?? info.dispute.auction_id
    const decision = data.decision ?? info.dispute.status
    const note = data.note ?? info.dispute.decision_note ?? null
    const records: NotificationRecord[] = []

    const winnerId = info.winner_customer_id
    if (winnerId) {
      records.push({
        type: "dispute_decided",
        scope_id: auctionId,
        user_id: winnerId,
        role: "customer",
        email: info.winner_email,
        resource_type: "dispute",
        data: {
          auction_id: auctionId,
          dispute_id: data.dispute_id,
          product_title: info.product_title,
          decision,
          note,
          role: "customer",
        },
      })
    }
    if (info.seller_id) {
      records.push({
        type: "dispute_decided",
        scope_id: auctionId,
        user_id: info.seller_id,
        role: "seller",
        email: info.seller_email,
        resource_type: "dispute",
        data: {
          auction_id: auctionId,
          dispute_id: data.dispute_id,
          product_title: info.product_title,
          decision,
          note,
          role: "seller",
        },
      })
    }
    await dispatchAuctionNotifications(container, records)
  } catch (error: any) {
    const logger = container.resolve<any>(ContainerRegistrationKeys.LOGGER)
    logger.error(`dispute.decided subscriber failed: ${error?.message ?? error}`)
  }
}

export const config: SubscriberConfig = {
  event: "dispute.decided",
}
