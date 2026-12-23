import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

/**
 * Stage A3 auction notifications.
 *
 * In-app notifications are written through Medusa's notification module on
 * the local `feed` / `seller_feed` channels. The feed row's unique
 * `idempotency_key` (`<type>:<scope_id>:<user_id>`) is the persistent dedupe
 * marker so a replayed event, a double-run job, or a second backend instance
 * never sends the same auction+user+type twice.
 *
 * Email is sent through the Resend HTTP API only when both RESEND_API_KEY and
 * RESEND_FROM_EMAIL are configured. Without them it logs once and no-ops.
 * (The bundled @mercurjs/resend notification provider indexes a fixed set of
 * stock Mercur templates and cannot send these custom EN+AR messages, so the
 * same Resend credentials are called directly with no new dependency.)
 */

export type AuctionNotificationType =
  | "outbid"
  | "ending_soon"
  | "won"
  | "second_chance"
  | "no_sale"
  | "reserve_not_met"
  | "entry_fee_confirmed"
  | "entry_fee_rejected"
  | "tier_activated"
  | "tier_queued"
  | "tier_expired"
  | "dispute_opened"
  | "dispute_decided"

export interface NotificationCopy {
  subject_en: string
  subject_ar: string
  body_en: string
  body_ar: string
}

function egp(n: any): string {
  const value = Number(n)
  return Number.isFinite(value) ? `${value} EGP` : ""
}

function egpAr(n: any): string {
  const value = Number(n)
  return Number.isFinite(value) ? `${value} جنيه` : ""
}

function label(data: Record<string, any>): string {
  return data.product_title ? `"${data.product_title}"` : "an auction"
}

function labelAr(data: Record<string, any>): string {
  return data.product_title ? `"${data.product_title}"` : "مزاد"
}

export function buildNotificationCopy(
  type: AuctionNotificationType | string,
  data: Record<string, any>
): NotificationCopy {
  const itemEn = label(data)
  const itemAr = labelAr(data)
  const amountEn = egp(data.amount)
  const amountAr = egpAr(data.amount)
  const deadlineEn = data.deadline ? new Date(data.deadline).toISOString() : ""
  const deadlineAr = data.deadline ? new Date(data.deadline).toISOString() : ""

  switch (type) {
    case "outbid":
      return {
        subject_en: `You were outbid on ${itemEn}`,
        subject_ar: `تم تجاوز عرضك في ${itemAr}`,
        body_en: `Another bidder placed a higher bid on ${itemEn}. Current price: ${amountEn}.`,
        body_ar: `قام مزايد آخر بعرض أعلى على ${itemAr}. السعر الحالي: ${amountAr}.`,
      }
    case "ending_soon":
      return {
        subject_en: `Auction ending soon: ${itemEn}`,
        subject_ar: `مزاد يقترب من الانتهاء: ${itemAr}`,
        body_en: `${itemEn} ends at ${deadlineEn}.`,
        body_ar: `ينتهي ${itemAr} في ${deadlineAr}.`,
      }
    case "won":
      if (data.role === "seller") {
        return {
          subject_en: `Your auction ${itemEn} has a winner`,
          subject_ar: `مزادك ${itemAr} له فائز`,
          body_en: `The auction closed at ${amountEn}. Confirm receipt in your vendor panel after payment is received.`,
          body_ar: `أُغلق المزاد عند ${amountAr}. أكّد الاستلام من لوحة البائع بعد استلام الدفع.`,
        }
      }
      return {
        subject_en: `You won ${itemEn}`,
        subject_ar: `لقد فزت بـ ${itemAr}`,
        body_en: `You won ${itemEn} at ${amountEn}.${deadlineEn ? ` Confirm payment with the seller before ${deadlineEn}.` : ""}`,
        body_ar: `لقد فزت بـ ${itemAr} بمبلغ ${amountAr}.${deadlineAr ? ` أكّد الدفع مع البائع قبل ${deadlineAr}.` : ""}`,
      }
    case "second_chance":
      if (data.role === "seller") {
        return {
          subject_en: `Second-chance offer started for ${itemEn}`,
          subject_ar: `بدأ عرض الفرصة الثانية لـ ${itemAr}`,
          body_en: `The previous winner did not confirm payment within 48 hours. The runner-up was offered ${itemEn} at ${amountEn}.`,
          body_ar: `لم يؤكد الفائز السابق الدفع خلال 48 ساعة. تم عرض ${itemAr} على المتسابق الثاني بمبلغ ${amountAr}.`,
        }
      }
      return {
        subject_en: `Second-chance offer: ${itemEn}`,
        subject_ar: `عرض فرصة ثانية: ${itemAr}`,
        body_en: `The previous winner did not complete the purchase. You may take ${itemEn} at your bid of ${amountEn}${deadlineEn ? ` before ${deadlineEn}` : ""}. Contact the seller to complete payment.`,
        body_ar: `لم يكمل الفائز السابق الشراء. يمكنك الحصول على ${itemAr} بعرضك البالغ ${amountAr}${deadlineAr ? ` قبل ${deadlineAr}` : ""}. تواصل مع البائع لإتمام الدفع.`,
      }
    case "no_sale":
      return {
        subject_en: `Auction ended with no sale: ${itemEn}`,
        subject_ar: `انتهى المزاد بدون بيع: ${itemAr}`,
        body_en: `${itemEn} ended with no sale${data.reason ? ` (${data.reason})` : ""}. You may relist it as a new auction.`,
        body_ar: `انتهى ${itemAr} بدون بيع${data.reason ? ` (${data.reason})` : ""}. يمكنك إعادة إدراجه كمزاد جديد.`,
      }
    case "reserve_not_met":
      return {
        subject_en: `Reserve not met for ${itemEn}`,
        subject_ar: `لم يتم الوصول للسعر الاحتياطي في ${itemAr}`,
        body_en: `${itemEn} ended without meeting the reserve price. Entry fees are not refunded for reserve-not-met auctions.`,
        body_ar: `انتهى ${itemAr} دون الوصول إلى السعر الاحتياطي. لا تُرد رسوم الدخول في المزادات التي لم تصل للسعر الاحتياطي.`,
      }
    case "entry_fee_confirmed":
      return {
        subject_en: `Entry fee confirmed for ${itemEn}`,
        subject_ar: `تم تأكيد رسوم الدخول لـ ${itemAr}`,
        body_en: `Your entry fee of ${amountEn} for ${itemEn} is confirmed. You can now bid.`,
        body_ar: `تم تأكيد رسوم الدخول البالغة ${amountAr} لـ ${itemAr}. يمكنك الآن المزايدة.`,
      }
    case "entry_fee_rejected":
      return {
        subject_en: `Entry fee rejected for ${itemEn}`,
        subject_ar: `تم رفض رسوم الدخول لـ ${itemAr}`,
        body_en: `Your entry fee payment of ${amountEn} for ${itemEn} was rejected${data.reason ? `: ${data.reason}` : ""}.`,
        body_ar: `تم رفض دفعة رسوم الدخول البالغة ${amountAr} لـ ${itemAr}${data.reason ? `: ${data.reason}` : ""}.`,
      }
    case "tier_activated":
      return {
        subject_en: `Tier ${data.tier} promotion activated`,
        subject_ar: `تم تفعيل ترقية الفئة ${data.tier}`,
        body_en: `Your tier ${data.tier} promotion (${data.duration_kind}) is now active${data.ends_at ? ` until ${new Date(data.ends_at).toISOString()}` : ""}.`,
        body_ar: `ترقية الفئة ${data.tier} (${data.duration_kind}) أصبحت نشطة${data.ends_at ? ` حتى ${new Date(data.ends_at).toISOString()}` : ""}.`,
      }
    case "tier_queued":
      return {
        subject_en: `Tier ${data.tier} promotion queued`,
        subject_ar: `تم إدراج ترقية الفئة ${data.tier} في الانتظار`,
        body_en: `Tier ${data.tier} slots are full. Your promotion is queued at position ${data.queue_position}.`,
        body_ar: `جميع أماكن الفئة ${data.tier} ممتلئة. ترقيتك في قائمة الانتظار بالمركز ${data.queue_position}.`,
      }
    case "tier_expired":
      return {
        subject_en: `Tier ${data.tier} promotion expired`,
        subject_ar: `انتهت صلاحية ترقية الفئة ${data.tier}`,
        body_en: `Your tier ${data.tier} promotion (${data.duration_kind}) has expired.`,
        body_ar: `انتهت صلاحية ترقية الفئة ${data.tier} (${data.duration_kind}).`,
      }
    case "dispute_opened":
      return {
        subject_en: `A dispute was opened on ${itemEn}`,
        subject_ar: `تم فتح نزاع على ${itemAr}`,
        body_en: `Dispute ${data.dispute_id} was opened on ${itemEn}${data.reason ? `: ${data.reason}` : ""}.`,
        body_ar: `تم فتح النزاع ${data.dispute_id} على ${itemAr}${data.reason ? `: ${data.reason}` : ""}.`,
      }
    case "dispute_decided":
      return {
        subject_en: `Dispute ${data.decision} for ${itemEn}`,
        subject_ar: `تم البت في النزاع (${data.decision}) لـ ${itemAr}`,
        body_en: `Dispute ${data.dispute_id} on ${itemEn} was decided: ${data.decision}${data.note ? ` (${data.note})` : ""}.`,
        body_ar: `تم البت في النزاع ${data.dispute_id} على ${itemAr}: ${data.decision}${data.note ? ` (${data.note})` : ""}.`,
      }
    default:
      return {
        subject_en: `Auction update: ${itemEn}`,
        subject_ar: `تحديث المزاد: ${itemAr}`,
        body_en: `There is an update for ${itemEn}.`,
        body_ar: `هناك تحديث لـ ${itemAr}.`,
      }
  }
}

export interface NotificationRecord {
  type: AuctionNotificationType | string
  scope_id: string
  user_id: string
  role: "customer" | "seller"
  email?: string | null
  resource_type?: string
  data?: Record<string, any>
}

export interface SendAuctionNotificationInput extends NotificationRecord {}

export interface SendAuctionNotificationResult {
  created: boolean
  duplicate: boolean
  emailed: boolean
}

let emailNoopLogged = false
let emailMissingRecipientLogged = false

export async function sendAuctionNotification(
  container: MedusaContainer,
  input: SendAuctionNotificationInput
): Promise<SendAuctionNotificationResult> {
  const logger = container.resolve<any>(ContainerRegistrationKeys.LOGGER)
  const data = input.data ?? {}
  const copy = buildNotificationCopy(input.type, data)
  const idempotencyKey = `${input.type}:${input.scope_id}:${input.user_id}`
  const channel = input.role === "seller" ? "seller_feed" : "feed"

  let created = false
  let duplicate = false

  try {
    const notificationService = container.resolve<any>(Modules.NOTIFICATION)
    const existing = await notificationService.listNotifications(
      { idempotency_key: idempotencyKey },
      { take: 1 }
    )
    if (existing?.length) {
      duplicate = true
      return { created: false, duplicate: true, emailed: false }
    }

    const result = await notificationService.createNotifications({
      to: input.user_id,
      channel,
      template: `auction_${input.type}`,
      data: {
        type: input.type,
        scope_id: input.scope_id,
        title: copy.subject_en,
        body: copy.body_en,
        title_ar: copy.subject_ar,
        body_ar: copy.body_ar,
        subject_en: copy.subject_en,
        subject_ar: copy.subject_ar,
        ...data,
      },
      trigger_type: input.type,
      resource_id: input.scope_id,
      resource_type: input.resource_type ?? "auction",
      receiver_id: input.user_id,
      idempotency_key: idempotencyKey,
    })

    created = Array.isArray(result) ? result.length > 0 : Boolean(result)
    if (!created) {
      // A concurrent event may have created the row between our check and
      // insert; treat it as already sent.
      duplicate = true
      return { created: false, duplicate: true, emailed: false }
    }
  } catch (error: any) {
    // Two instances (or an event subscriber racing the job's direct send) may
    // hit the unique idempotency index at the same time. Re-check before
    // treating the failure as an error so a duplicate stays a quiet no-op.
    try {
      const notificationService = container.resolve<any>(Modules.NOTIFICATION)
      const existing = await notificationService.listNotifications(
        { idempotency_key: idempotencyKey },
        { take: 1 }
      )
      if (existing?.length) {
        return { created: false, duplicate: true, emailed: false }
      }
    } catch {
      // fall through to logging
    }
    logger.error(
      `auction notification ${input.type} feed failed for ${input.user_id}: ${error?.message ?? error}`
    )
    return { created: false, duplicate: false, emailed: false }
  }

  let emailed = false
  const apiKey = process.env.RESEND_API_KEY?.trim()
  const from = process.env.RESEND_FROM_EMAIL?.trim()
  if (!apiKey || !from) {
    if (!emailNoopLogged) {
      emailNoopLogged = true
      logger.info(
        "auction email notifications disabled: RESEND_API_KEY/RESEND_FROM_EMAIL not set (no-op)"
      )
    }
    return { created, duplicate, emailed: false }
  }

  if (!input.email) {
    if (!emailMissingRecipientLogged) {
      emailMissingRecipientLogged = true
      logger.info("auction email skipped: recipient has no email address")
    }
    return { created, duplicate, emailed: false }
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: input.email,
        subject: `${copy.subject_en} — ${copy.subject_ar}`,
        text: `${copy.body_en}\n\n${copy.body_ar}`,
      }),
    })
    if (!response.ok) {
      const body = await response.text().catch(() => "")
      logger.error(
        `auction notification ${input.type} email failed (${response.status}): ${body}`
      )
    } else {
      emailed = true
    }
  } catch (error: any) {
    logger.error(
      `auction notification ${input.type} email error: ${error?.message ?? error}`
    )
  }

  return { created, duplicate, emailed }
}

export async function dispatchAuctionNotifications(
  container: MedusaContainer,
  records: SendAuctionNotificationInput[] | undefined | null
): Promise<SendAuctionNotificationResult[]> {
  const results: SendAuctionNotificationResult[] = []
  if (!records || !records.length) return results
  const logger = container.resolve<any>(ContainerRegistrationKeys.LOGGER)
  for (const record of records) {
    try {
      results.push(await sendAuctionNotification(container, record))
    } catch (error: any) {
      logger.error(
        `auction notification dispatch failed for ${record.type}: ${error?.message ?? error}`
      )
      results.push({ created: false, duplicate: false, emailed: false })
    }
  }
  return results
}
