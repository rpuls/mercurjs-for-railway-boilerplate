export type AuctionStatus =
  | "draft"
  | "scheduled"
  | "live"
  | "ended"
  | "winner_pending"
  | "winner_confirmed"
  | "shipped"
  | "completed"
  | "no_sale"
  | "reserve_not_met"
  | "cancelled"

export type IncrementMode = "tiered" | "custom"
export type PaymentArrangement = "prepaid" | "cod" | "either"
export type EntryFeeStatus =
  | "pending_confirmation"
  | "confirmed"
  | "refunded"
  | "waived"

export interface AuctionBid {
  id: string
  amount: number
  created_at: string
  bidder_label: string
}

export interface AuctionSummary {
  id: string
  product_id: string
  seller_id: string
  status: AuctionStatus
  starting_price: number
  current_price: number
  bid_count: number
  entry_fee: number
  starts_at: string
  ends_at: string
  buy_now_price: number | null
  tier: number | null
  tier_badge: number | null
}

export interface AuctionDetail extends AuctionSummary {
  original_ends_at: string | null
  extension_seconds_used: number
  anti_sniping_enabled: boolean
  increment_mode: IncrementMode
  increment: number
  min_next_bid: number
  payment_arrangement: PaymentArrangement
  shipping_fee: number | null
  created_at: string
  bids: AuctionBid[]
  my_entry_fee_status?: EntryFeeStatus | null
}

export interface AuctionListResponse {
  auctions: AuctionSummary[]
  count: number
  limit: number
  offset: number
}

export interface AuctionDetailResponse {
  auction: AuctionDetail
}

export interface AuctionConfirmReceiptResponse {
  auction: {
    id: string
    status: AuctionStatus
    [key: string]: unknown
  }
}

export interface AuctionBidResponse {
  bid: {
    id: string
    auction_id: string
    customer_id?: string
    amount: number
    idempotency_key?: string
    created_at?: string
  }
  current_price: number
  ends_at: string
  bid_count: number
  extended: boolean
  idempotent: boolean
}

export interface BuyNowResponse {
  bid: AuctionBidResponse["bid"]
  auction: AuctionSummary
  current_price: number
  ends_at: string
  status: AuctionStatus
}

export interface EntryFeePayment {
  id: string
  auction_id: string
  customer_id?: string
  amount: number
  vat_amount: number
  status: EntryFeeStatus
  transfer_reference: string | null
  confirmed_by?: string | null
  confirmed_at?: string | null
  refund_reason?: string | null
  created_at?: string
  updated_at?: string
}

export interface EntryFeeResponse {
  entry_fee_payment: EntryFeePayment
  created: boolean
}

export interface MyBid {
  id: string
  auction_id: string
  amount: number
  idempotency_key?: string
  created_at: string
  state: "winning" | "outbid" | "won" | "lost"
  auction: {
    id: string
    product_id: string
    seller_id: string
    status: AuctionStatus
    starting_price: number
    current_price: number
    bid_count: number
    entry_fee: number
    starts_at: string
    ends_at: string
    buy_now_price: number | null
  }
}

export interface MyBidsResponse {
  bids: MyBid[]
  count: number
  limit: number
  offset: number
}

export interface MyEntryFee extends EntryFeePayment {
  auction: {
    id: string
    product_id: string
    seller_id: string
    status: AuctionStatus
    starting_price: number
    entry_fee: number
    starts_at: string
    ends_at: string
  } | null
}

export interface MyEntryFeesResponse {
  entry_fee_payments: MyEntryFee[]
  count: number
  limit: number
  offset: number
}

export interface WinnerContact {
  role: string
  id: string
  name: string | null
  email: string | null
  phone: string | null
}

export interface WinnerContactResponse {
  auction_id: string
  contact: WinnerContact
}

export interface Dispute {
  id: string
  auction_id: string
  opened_by: "buyer" | "vendor"
  reason: string
  evidence: {
    text?: string
    file_refs?: string[]
  }
  status: string
  created_at?: string
}

export interface DisputeResponse {
  dispute: Dispute
}

export interface AuctionProduct {
  id: string
  title: string
  handle: string
  thumbnail: string | null
  description?: string | null
  images: { id: string; url: string }[]
  categories: { id: string; name: string; handle: string }[]
  seller: {
    id: string
    name: string
    handle: string
  } | null
}

export interface AuctionCardView extends AuctionSummary {
  product: AuctionProduct | null
}

export interface AuctionApiError {
  code: string
  message: string
  status: number
}

export type AuctionApiResult<T> =
  | { ok: true; data: T; status: number }
  | { ok: false; error: AuctionApiError; status: number }
