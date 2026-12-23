import {
  AuctionStatus,
  IncrementMode,
  PaymentArrangement,
  TierPurchaseAssignedBy,
  TierPurchaseDurationKind,
  TierPurchaseStatus,
  TierPurchaseTier,
} from "./models"
import { PLATFORM_SETTING_DEFAULTS } from "./defaults"

export class AuctionApiError extends Error {
  readonly __auctionApiError = true
  readonly statusCode: number
  readonly code: string
  readonly type: string

  constructor(statusCode: number, code: string, message: string, type?: string) {
    super(message)
    this.name = "AuctionApiError"
    this.statusCode = statusCode
    this.code = code
    this.type = type ?? defaultTypeForStatus(statusCode)
  }
}

function defaultTypeForStatus(statusCode: number): string {
  switch (statusCode) {
    case 401:
      return "unauthorized"
    case 402:
      return "payment_required"
    case 403:
      return "not_allowed"
    case 404:
      return "not_found"
    case 409:
      return "conflict"
    default:
      return "invalid_data"
  }
}

export function badRequest(code: string, message: string): AuctionApiError {
  return new AuctionApiError(400, code, message)
}

export function notFound(code: string, message: string): AuctionApiError {
  return new AuctionApiError(404, code, message)
}

export function unauthorized(): AuctionApiError {
  return new AuctionApiError(401, "unauthorized", "Unauthorized")
}

export function forbidden(code: string, message: string): AuctionApiError {
  return new AuctionApiError(403, code, message)
}

export function paymentRequired(code: string, message: string): AuctionApiError {
  return new AuctionApiError(402, code, message)
}

export function conflict(code: string, message: string): AuctionApiError {
  return new AuctionApiError(409, code, message)
}

export const VAT_NUMERATOR = 14
export const VAT_DENOMINATOR = 114

/** VAT portion included in an integer EGP gross fee: round(fee * 14 / 114). */
export function computeVat(amount: number): number {
  return Math.round((amount * VAT_NUMERATOR) / VAT_DENOMINATOR)
}

/** Auto-tiered bid increment menu: <5k: 50, 5-15k: 100, 15-30k: 250, >30k: 500. */
export function tieredIncrement(currentPrice: number): number {
  if (currentPrice < 5000) return 50
  if (currentPrice < 15000) return 100
  if (currentPrice < 30000) return 250
  return 500
}

export interface IncrementConfig {
  increment_mode: string
  custom_increment: number | null
}

export function incrementFor(
  auction: IncrementConfig,
  currentPrice: number
): number {
  if (auction.increment_mode === IncrementMode.CUSTOM) {
    return Number(auction.custom_increment ?? 0)
  }
  return tieredIncrement(currentPrice)
}

export function minNextBidFor(
  auction: IncrementConfig & { starting_price: number },
  currentPrice: number,
  bidCount: number
): number {
  if (bidCount === 0) {
    return Number(auction.starting_price)
  }
  return Number(currentPrice) + incrementFor(auction, currentPrice)
}

export function isLiveStatus(status: string): boolean {
  return status === AuctionStatus.LIVE
}

export function isOpenForBids(
  auction: { status: string; ends_at: Date | string },
  now: Date = new Date()
): boolean {
  if (auction.status !== AuctionStatus.LIVE) return false
  return now.getTime() < new Date(auction.ends_at).getTime()
}

export function isEntryFeeRequestableStatus(status: string): boolean {
  return status === AuctionStatus.LIVE || status === AuctionStatus.SCHEDULED
}

export const NON_ENDED_BLOCKING_AUCTION_STATUSES = [
  AuctionStatus.DRAFT,
  AuctionStatus.SCHEDULED,
  AuctionStatus.LIVE,
  AuctionStatus.WINNER_PENDING,
  AuctionStatus.WINNER_CONFIRMED,
  AuctionStatus.SHIPPED,
]

export const ENDED_OR_CLOSED_AUCTION_STATUSES = [
  AuctionStatus.ENDED,
  AuctionStatus.WINNER_PENDING,
  AuctionStatus.WINNER_CONFIRMED,
  AuctionStatus.SHIPPED,
  AuctionStatus.COMPLETED,
  AuctionStatus.NO_SALE,
  AuctionStatus.RESERVE_NOT_MET,
  AuctionStatus.CANCELLED,
]

/** Entry-fee statuses that allow bidding / buy-now (owner-waived fees count as paid). */
export const ENTRY_FEE_BIDDING_STATUSES = ["confirmed", "waived"]

export const TERMINAL_AUCTION_STATUSES = [
  AuctionStatus.ENDED,
  AuctionStatus.COMPLETED,
  AuctionStatus.NO_SALE,
  AuctionStatus.RESERVE_NOT_MET,
  AuctionStatus.CANCELLED,
]

export const AUCTION_CANCELLABLE_STATUSES = [
  AuctionStatus.SCHEDULED,
  AuctionStatus.LIVE,
]

export function isAuctionPastEnd(
  auction: { ends_at: Date | string },
  now: Date = new Date()
): boolean {
  return now.getTime() >= new Date(auction.ends_at).getTime()
}

export function auctionIsEnded(
  auction: { status: string; ends_at: Date | string; winner_customer_id?: string | null },
  now: Date = new Date()
): boolean {
  if (ENDED_OR_CLOSED_AUCTION_STATUSES.includes(auction.status as any)) {
    return true
  }
  return isAuctionPastEnd(auction, now)
}

export const INCREMENT_MODES = Object.values(IncrementMode)
export const PAYMENT_ARRANGEMENTS = Object.values(PaymentArrangement)
export const TIER_VALUES = Object.values(TierPurchaseTier)
export const DURATION_KINDS = Object.values(TierPurchaseDurationKind)
export const ASSIGNED_BY_VALUES = Object.values(TierPurchaseAssignedBy)
export const TIER_PURCHASE_STATUSES = Object.values(TierPurchaseStatus)

export const DURATION_KIND_SUFFIX: Record<string, string> = {
  [TierPurchaseDurationKind.PER_AUCTION]: "per_auction",
  [TierPurchaseDurationKind.H24]: "24h",
  [TierPurchaseDurationKind.H72]: "72h",
  [TierPurchaseDurationKind.D7]: "7d",
}

export type PlatformSettings = Record<string, any>

export function settingsMapFromRows(rows: { key: string; value: any }[]): PlatformSettings {
  const merged: PlatformSettings = { ...PLATFORM_SETTING_DEFAULTS }
  for (const row of rows) {
    let value = row.value
    if (typeof value === "string") {
      try {
        value = JSON.parse(value)
      } catch {
        // keep raw string
      }
    }
    merged[row.key] = value
  }
  return merged
}

export function toInt(value: any): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value
  if (typeof value === "string" && value.trim() !== "" && /^-?\d+$/.test(value.trim())) {
    return Number.parseInt(value, 10)
  }
  return null
}

export function toNumberSetting(settings: PlatformSettings, key: string): number {
  const n = toInt(settings[key])
  if (n === null) {
    return Number(PLATFORM_SETTING_DEFAULTS[key as keyof typeof PLATFORM_SETTING_DEFAULTS] ?? 0)
  }
  return n
}

export function toBoolSetting(settings: PlatformSettings, key: string): boolean {
  const val = settings[key]
  if (typeof val === "boolean") return val
  if (val === "true") return true
  if (val === "false") return false
  return Boolean(PLATFORM_SETTING_DEFAULTS[key as keyof typeof PLATFORM_SETTING_DEFAULTS] ?? false)
}

export function validateEnumValue<T extends string | number>(
  value: any,
  allowed: readonly T[],
  code: string,
  field: string
): T {
  if (!allowed.includes(value)) {
    throw badRequest(code, `Invalid ${field}. Allowed values: ${allowed.join(", ")}`)
  }
  return value as T
}

export function validateInteger(
  value: any,
  code: string,
  field: string,
  opts: { min?: number; max?: number } = {}
): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw badRequest(code, `${field} must be an integer`)
  }
  if (opts.min !== undefined && value < opts.min) {
    throw badRequest(code, `${field} must be >= ${opts.min}`)
  }
  if (opts.max !== undefined && value > opts.max) {
    throw badRequest(code, `${field} must be <= ${opts.max}`)
  }
  return value
}

export function parsePagination(
  query: Record<string, any>,
  defaults: { limit?: number; maxLimit?: number } = {}
): { limit: number; offset: number } {
  const defaultLimit = defaults.limit ?? 20
  const maxLimit = defaults.maxLimit ?? 100
  let limit = defaultLimit
  let offset = 0
  if (query.limit !== undefined && query.limit !== "") {
    const parsed = toInt(query.limit)
    if (parsed === null || parsed < 1) {
      throw badRequest("invalid_pagination", "limit must be a positive integer")
    }
    limit = Math.min(parsed, maxLimit)
  }
  if (query.offset !== undefined && query.offset !== "") {
    const parsed = toInt(query.offset)
    if (parsed === null || parsed < 0) {
      throw badRequest("invalid_pagination", "offset must be a non-negative integer")
    }
    offset = parsed
  }
  return { limit, offset }
}

export function parseOptionalDate(value: any, field: string): Date | null {
  if (value === undefined || value === null || value === "") return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    throw badRequest("invalid_date", `${field} must be a valid date`)
  }
  return date
}

export function isNonEmptyString(value: any): value is string {
  return typeof value === "string" && value.trim().length > 0
}
