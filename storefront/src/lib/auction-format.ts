import { convertToLocale } from "@/lib/helpers/money"
import type { AuctionStrings } from "@/lib/auction-strings"
import { formatAuctionString } from "@/lib/auction-strings"
import type { AuctionStatus, PaymentArrangement } from "@/types/auction"

export const formatEgp = (amount: number) =>
  convertToLocale({
    amount,
    currency_code: "egp",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })

export const computeVatPortion = (amount: number) =>
  Math.round((amount * 14) / 114)

export type CountdownParts = {
  days: number
  hours: number
  minutes: number
  seconds: number
  totalMs: number
}

export const getCountdownParts = (targetMs: number, nowMs: number): CountdownParts => {
  const totalMs = Math.max(0, targetMs - nowMs)
  const totalSeconds = Math.floor(totalMs / 1000)
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return { days, hours, minutes, seconds, totalMs }
}

export const formatCountdown = (
  parts: CountdownParts,
  strings: AuctionStrings
): string => {
  const chunks: string[] = []
  if (parts.days > 0) chunks.push(`${parts.days}${strings.detail.daysShort}`)
  if (parts.hours > 0 || parts.days > 0) {
    chunks.push(`${parts.hours}${strings.detail.hoursShort}`)
  }
  chunks.push(`${parts.minutes}${strings.detail.minutesShort}`)
  chunks.push(`${parts.seconds}${strings.detail.secondsShort}`)
  return chunks.join(" ")
}

export const formatRelativeTime = (
  isoDate: string,
  strings: AuctionStrings,
  nowMs: number = Date.now()
): string => {
  const ts = new Date(isoDate).getTime()
  if (Number.isNaN(ts)) return strings.detail.relativeJustNow
  const diffSeconds = Math.max(0, Math.floor((nowMs - ts) / 1000))
  if (diffSeconds < 5) return strings.detail.relativeJustNow
  if (diffSeconds < 60) {
    return formatAuctionString(strings.detail.relativeSecondsAgo, {
      count: diffSeconds,
    })
  }
  const diffMinutes = Math.floor(diffSeconds / 60)
  if (diffMinutes < 60) {
    return formatAuctionString(strings.detail.relativeMinutesAgo, {
      count: diffMinutes,
    })
  }
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) {
    return formatAuctionString(strings.detail.relativeHoursAgo, {
      count: diffHours,
    })
  }
  const diffDays = Math.floor(diffHours / 24)
  return formatAuctionString(strings.detail.relativeDaysAgo, { count: diffDays })
}

export const paymentArrangementLabel = (
  arrangement: PaymentArrangement | string | null | undefined,
  strings: AuctionStrings
): string => {
  switch (arrangement) {
    case "prepaid":
      return strings.detail.paymentPrepaid
    case "cod":
      return strings.detail.paymentCod
    case "either":
      return strings.detail.paymentEither
    default:
      return "-"
  }
}

export const auctionStatusLabel = (
  status: AuctionStatus | string,
  strings: AuctionStrings
): string => {
  switch (status) {
    case "live":
      return strings.card.endsIn
    case "scheduled":
      return strings.card.scheduledBadge
    case "ended":
      return strings.detail.ended
    case "winner_pending":
      return strings.detail.winnerPending
    case "winner_confirmed":
      return strings.detail.winnerConfirmed
    case "shipped":
      return strings.detail.shipped
    case "completed":
      return strings.detail.completed
    case "cancelled":
      return strings.detail.cancelled
    case "no_sale":
      return strings.detail.noSale
    case "reserve_not_met":
      return strings.detail.reserveNotMet
    default:
      return status
  }
}

export const isEndedOutcomeStatus = (status: string): boolean => {
  return [
    "ended",
    "winner_pending",
    "winner_confirmed",
    "shipped",
    "completed",
    "no_sale",
    "reserve_not_met",
    "cancelled",
  ].includes(status)
}

const decodeHtmlEntities = (value: string): string => {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
}

export const stripHtml = (value?: string | null): string => {
  if (!value) return ""
  return decodeHtmlEntities(value.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim()
}

export const extractCondition = (description?: string | null): string | null => {
  const text = stripHtml(description)
  if (!text) return null
  const match = text.match(/Condition:\s*([^.]+(?:\([^)]*\))?)/i)
  if (match?.[1]) return match[1].trim()
  const titleCondition = text.match(
    /\b(sealed new|like new|open box|excellent|very good|good condition)\b/i
  )
  return titleCondition ? titleCondition[1] : null
}
