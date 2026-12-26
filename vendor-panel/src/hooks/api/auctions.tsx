import {
  QueryKey,
  useMutation,
  UseMutationOptions,
  useQuery,
  UseQueryOptions,
} from "@tanstack/react-query"
import { fetchQuery } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"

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
export type TierValue = 1 | 2 | 3
export type TierDurationKind = "per_auction" | "24h" | "72h" | "7d"

export interface AuctionBid {
  id: string
  amount: number
  created_at: string
  bidder_label: string
}

export interface WinnerContact {
  role: string
  id: string
  name: string | null
  email: string | null
  phone: string | null
}

export interface Auction {
  id: string
  product_id: string
  seller_id: string
  status: AuctionStatus
  starting_price: number
  reserve_price: number | null
  buy_now_price: number | null
  increment_mode: IncrementMode
  custom_increment: number | null
  entry_fee: number
  starts_at: string
  ends_at: string
  original_ends_at: string | null
  extension_seconds_used: number
  anti_sniping_enabled: boolean
  payment_arrangement: PaymentArrangement
  shipping_fee: number | null
  winner_customer_id?: string | null
  winner_bid_id?: string | null
  shipped_at?: string | null
  created_at: string
  updated_at: string
  current_price: number
  bid_count: number
  buy_now_available: boolean
  tier: number | null
  tier_badge: number | null
  bids?: AuctionBid[]
  min_next_bid?: number
  increment?: number
  winner_contact?: WinnerContact | null
}

export interface AuctionListResponse {
  auctions: Auction[]
  count: number
  limit: number
  offset: number
}

export interface CreateAuctionPayload {
  product_id: string
  starting_price: number
  reserve_price?: number
  buy_now_price?: number
  increment_mode: IncrementMode
  custom_increment?: number
  entry_fee?: number
  starts_at?: string
  duration_days: number
  anti_sniping_enabled: boolean
  payment_arrangement: PaymentArrangement
  shipping_fee?: number
}

export interface TierPurchase {
  id: string
  seller_id: string
  product_id: string | null
  auction_id: string | null
  tier: TierValue
  duration_kind: TierDurationKind
  price: number
  status: string
  starts_at: string | null
  ends_at: string | null
  queue_position: number | null
  assigned_by: string
  transfer_reference: string | null
  confirmed_by: string | null
  created_at: string
  updated_at: string
}

export interface TierPurchaseListResponse {
  tier_purchases: TierPurchase[]
  count: number
  limit: number
  offset: number
}

export interface RequestTierPurchasePayload {
  product_id?: string
  auction_id?: string
  tier: TierValue
  duration_kind: TierDurationKind
  transfer_reference: string
}

export interface RequestTierPurchaseResponse {
  tier_purchase: TierPurchase
  ledger_entry: any
  slot_occupancy: number
  slot_cap: number
  queue_length: number
  seller_id: string
}

const AUCTIONS_QUERY_KEY = "auctions" as const
export const auctionsQueryKeys = queryKeysFactory(AUCTIONS_QUERY_KEY)

const TIER_PURCHASES_QUERY_KEY = "tier_purchases" as const
export const tierPurchasesQueryKeys = queryKeysFactory(
  TIER_PURCHASES_QUERY_KEY
)

type ListQuery = { limit?: number; offset?: number; status?: string }

export const useAuctions = (
  query?: ListQuery,
  options?: Omit<
    UseQueryOptions<AuctionListResponse, Error, AuctionListResponse, QueryKey>,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () =>
      fetchQuery("/vendor/auctions", {
        method: "GET",
        query: query as Record<string, string | number>,
      }),
    queryKey: auctionsQueryKeys.list(query),
    ...options,
  })

  return {
    auctions: data?.auctions ?? [],
    count: data?.count ?? 0,
    ...rest,
  }
}

export const useAuction = (
  id: string,
  options?: Omit<
    UseQueryOptions<{ auction: Auction }, Error, { auction: Auction }, QueryKey>,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () =>
      fetchQuery(`/vendor/auctions/${id}`, {
        method: "GET",
      }),
    queryKey: auctionsQueryKeys.detail(id),
    enabled: Boolean(id),
    ...options,
  })

  return {
    auction: data?.auction,
    ...rest,
  }
}

export const useCreateAuction = (
  options?: UseMutationOptions<
    { auction: Auction },
    Error,
    CreateAuctionPayload
  >
) => {
  return useMutation({
    mutationFn: (payload) =>
      fetchQuery("/vendor/auctions", {
        method: "POST",
        body: payload,
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: auctionsQueryKeys.lists(),
      })
      options?.onSuccess?.(data, variables, context)
    },
    ...options,
  })
}

export const useCancelAuction = (
  id: string,
  options?: UseMutationOptions<any, Error, void>
) => {
  return useMutation({
    mutationFn: () =>
      fetchQuery(`/vendor/auctions/${id}/cancel`, {
        method: "POST",
        body: {},
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: auctionsQueryKeys.detail(id),
      })
      queryClient.invalidateQueries({
        queryKey: auctionsQueryKeys.lists(),
      })
      options?.onSuccess?.(data, variables, context)
    },
    ...options,
  })
}

export const useConfirmAuctionReceipt = (
  id: string,
  options?: UseMutationOptions<{ auction: Auction }, Error, void>
) => {
  return useMutation({
    mutationFn: () =>
      fetchQuery(`/vendor/auctions/${id}/confirm-receipt`, {
        method: "POST",
        body: {},
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: auctionsQueryKeys.detail(id),
      })
      queryClient.invalidateQueries({
        queryKey: auctionsQueryKeys.lists(),
      })
      options?.onSuccess?.(data, variables, context)
    },
    ...options,
  })
}

export const useMarkAuctionShipped = (
  id: string,
  options?: UseMutationOptions<{ auction: Auction }, Error, void>
) => {
  return useMutation({
    mutationFn: () =>
      fetchQuery(`/vendor/auctions/${id}/mark-shipped`, {
        method: "POST",
        body: {},
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: auctionsQueryKeys.detail(id),
      })
      queryClient.invalidateQueries({
        queryKey: auctionsQueryKeys.lists(),
      })
      options?.onSuccess?.(data, variables, context)
    },
    ...options,
  })
}

export const useTierPurchases = (
  query?: ListQuery,
  options?: Omit<
    UseQueryOptions<
      TierPurchaseListResponse,
      Error,
      TierPurchaseListResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () =>
      fetchQuery("/vendor/tier-purchases", {
        method: "GET",
        query: query as Record<string, string | number>,
      }),
    queryKey: tierPurchasesQueryKeys.list(query),
    ...options,
  })

  return {
    tier_purchases: data?.tier_purchases ?? [],
    count: data?.count ?? 0,
    ...rest,
  }
}

export const useRequestTierPurchase = (
  options?: UseMutationOptions<
    RequestTierPurchaseResponse,
    Error,
    RequestTierPurchasePayload
  >
) => {
  return useMutation({
    mutationFn: (payload) =>
      fetchQuery("/vendor/tier-purchases", {
        method: "POST",
        body: payload,
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: tierPurchasesQueryKeys.lists(),
      })
      options?.onSuccess?.(data, variables, context)
    },
    ...options,
  })
}
