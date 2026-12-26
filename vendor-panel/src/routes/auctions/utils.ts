export type BadgeColor = "green" | "red" | "blue" | "orange" | "grey" | "purple"

export const formatEgp = (amount: number | null | undefined): string => {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return "-"
  }

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "EGP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(amount))
}

export const auctionStatusColor = (status: string): BadgeColor => {
  switch (status) {
    case "live":
      return "green"
    case "scheduled":
      return "blue"
    case "winner_pending":
      return "orange"
    case "winner_confirmed":
    case "completed":
      return "green"
    case "shipped":
      return "blue"
    case "reserve_not_met":
      return "orange"
    case "cancelled":
      return "red"
    case "draft":
    case "ended":
    case "no_sale":
    default:
      return "grey"
  }
}

export const tierPurchaseStatusColor = (status: string): BadgeColor => {
  switch (status) {
    case "requested":
      return "orange"
    case "paid_confirmed":
      return "blue"
    case "active":
      return "green"
    case "queued":
      return "purple"
    case "revoked":
      return "red"
    case "expired":
    case "refunded":
    default:
      return "grey"
  }
}

export const getCountdownParts = (remainingMs: number) => {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000))
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  return { days, hours, minutes, seconds }
}

const KNOWN_ERROR_CODES = new Set([
  "product_id_required",
  "invalid_starting_price",
  "invalid_reserve_price",
  "invalid_buy_now_price",
  "invalid_increment_mode",
  "invalid_custom_increment",
  "invalid_anti_sniping_enabled",
  "invalid_payment_arrangement",
  "invalid_shipping_fee",
  "invalid_duration",
  "duration_out_of_bounds",
  "entry_fee_out_of_bounds",
  "invalid_starts_at",
  "invalid_date",
  "product_not_found",
  "auction_already_exists",
  "auction_not_found",
  "auction_not_cancellable",
  "invalid_auction_status",
  "invalid_tier",
  "invalid_duration_kind",
  "transfer_reference_required",
  "product_auction_mismatch",
  "product_or_auction_required",
  "invalid_status",
  "unauthorized",
])

export const getAuctionErrorCode = (error: unknown): string | undefined => {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === "string" && code.length > 0 ? code : undefined
}

export const getAuctionErrorKey = (error: unknown): string => {
  const code = getAuctionErrorCode(error)
  if (code && KNOWN_ERROR_CODES.has(code)) {
    return `auctions.errors.${code}`
  }

  const status = (error as { status?: unknown } | null)?.status
  if (status === 404) {
    return "auctions.errors.auction_not_found"
  }
  if (status === 401) {
    return "auctions.errors.unauthorized"
  }

  return "auctions.errors.generic"
}
