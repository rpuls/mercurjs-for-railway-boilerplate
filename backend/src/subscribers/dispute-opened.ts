import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  dispatchAuctionNotifications,
  type NotificationRecord,
} from "../modules/auction/notifications"

export default async function disputeOpenedHandler({
  event,
  container,
}: SubscriberArgs<{
  dispute_id: string
  auction_id: string
  opened_by?: "buyer" | "vendor"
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
    const openedBy = data.opened_by ?? info.dispute.opened_by
    const records: NotificationRecord[] = []

    if (openedBy === "buyer") {
      if (info.seller_id) {
        records.push({
          type: "dispute_opened",
          scope_id: auctionId,
          user_id: info.seller_id,
          role: "seller",
          email: info.seller_email,
          resource_type: "dispute",
          data: {
            auction_id: auctionId,
            dispute_id: data.dispute_id,
            product_title: info.product_title,
            reason: info.dispute.reason,
            role: "seller",
          },
        })
      }
    } else {
      const winnerId = info.winner_customer_id
      if (winnerId) {
        records.push({
          type: "dispute_opened",
          scope_id: auctionId,
          user_id: winnerId,
          role: "customer",
          email: info.winner_email,
          resource_type: "dispute",
          data: {
            auction_id: auctionId,
            dispute_id: data.dispute_id,
            product_title: info.product_title,
            reason: info.dispute.reason,
            role: "customer",
          },
        })
      }
    }
    await dispatchAuctionNotifications(container, records)
  } catch (error: any) {
    const logger = container.resolve<any>(ContainerRegistrationKeys.LOGGER)
    logger.error(`dispute.opened subscriber failed: ${error?.message ?? error}`)
  }
}

export const config: SubscriberConfig = {
  event: "dispute.opened",
}
