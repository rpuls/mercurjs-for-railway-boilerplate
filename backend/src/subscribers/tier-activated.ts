import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  dispatchAuctionNotifications,
  type NotificationRecord,
} from "../modules/auction/notifications"

export default async function tierActivatedHandler({
  event,
  container,
}: SubscriberArgs<{ tier_purchase_id: string }>) {
  try {
    const data = event.data
    if (!data?.tier_purchase_id) return
    const service = container.resolve<any>("auction")
    const info = await service.getTierPurchaseNotificationInfo({
      tier_purchase_id: data.tier_purchase_id,
    })
    if (!info) return
    const purchase = info.tier_purchase
    const record: NotificationRecord = {
      type: "tier_activated",
      scope_id: purchase.id,
      user_id: purchase.seller_id,
      role: "seller",
      email: info.seller_email,
      resource_type: "tier_purchase",
      data: {
        tier: Number(purchase.tier),
        duration_kind: purchase.duration_kind,
        starts_at: purchase.starts_at,
        ends_at: purchase.ends_at,
        queue_position: purchase.queue_position,
        auction_id: purchase.auction_id,
        product_id: purchase.product_id,
      },
    }
    await dispatchAuctionNotifications(container, [record])
  } catch (error: any) {
    const logger = container.resolve<any>(ContainerRegistrationKeys.LOGGER)
    logger.error(`tier.activated subscriber failed: ${error?.message ?? error}`)
  }
}

export const config: SubscriberConfig = {
  event: "tier.activated",
}
