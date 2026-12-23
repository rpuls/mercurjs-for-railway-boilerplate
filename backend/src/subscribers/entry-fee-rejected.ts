import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  dispatchAuctionNotifications,
  type NotificationRecord,
} from "../modules/auction/notifications"

export default async function entryFeeRejectedHandler({
  event,
  container,
}: SubscriberArgs<{
  entry_fee_payment_id: string
  auction_id: string
  customer_id: string
  amount: number
  reason?: string | null
}>) {
  try {
    const data = event.data
    if (!data?.auction_id || !data?.customer_id) return
    const service = container.resolve<any>("auction")
    const info = await service.getAuctionNotificationInfo({
      auction_id: data.auction_id,
    })
    if (!info) return
    const email = await service.getCustomerEmail({ customer_id: data.customer_id })
    const record: NotificationRecord = {
      type: "entry_fee_rejected",
      scope_id: data.auction_id,
      user_id: data.customer_id,
      role: "customer",
      email,
      resource_type: "entry_fee_payment",
      data: {
        auction_id: data.auction_id,
        entry_fee_payment_id: data.entry_fee_payment_id,
        product_title: info.product_title,
        amount: Number(data.amount ?? 0),
        reason: data.reason ?? null,
        role: "customer",
      },
    }
    await dispatchAuctionNotifications(container, [record])
  } catch (error: any) {
    const logger = container.resolve<any>(ContainerRegistrationKeys.LOGGER)
    logger.error(
      `entry_fee.rejected subscriber failed: ${error?.message ?? error}`
    )
  }
}

export const config: SubscriberConfig = {
  event: "entry_fee.rejected",
}
