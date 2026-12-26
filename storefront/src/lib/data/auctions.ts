"use server"

import { getAuthHeaders } from "./cookies"
import type {
  AuctionApiResult,
  AuctionBidResponse,
  AuctionCardView,
  AuctionConfirmReceiptResponse,
  AuctionDetail,
  AuctionDetailResponse,
  AuctionListResponse,
  AuctionProduct,
  BuyNowResponse,
  DisputeResponse,
  EntryFeeResponse,
  MyBidsResponse,
  MyEntryFeesResponse,
  WinnerContactResponse,
} from "@/types/auction"

const BACKEND_URL = process.env.MEDUSA_BACKEND_URL || "http://localhost:9000"

type QueryValue = string | number | boolean | undefined | null | string[] | number[]

const buildQuery = (query?: Record<string, QueryValue>): string => {
  if (!query) return ""
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue
    if (Array.isArray(value)) {
      for (const item of value) {
        params.append(key, String(item))
      }
    } else {
      params.append(key, String(value))
    }
  }
  const text = params.toString()
  return text ? `?${text}` : ""
}

async function auctionFetch<T>(
  path: string,
  options: {
    method?: "GET" | "POST"
    body?: Record<string, any>
    query?: Record<string, QueryValue>
  } = {}
): Promise<AuctionApiResult<T>> {
  const method = options.method || "GET"
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-publishable-api-key":
      process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY as string,
    ...(await getAuthHeaders()),
  }

  try {
    const response = await fetch(
      `${BACKEND_URL}${path}${buildQuery(options.query)}`,
      {
        method,
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        cache: "no-store",
      }
    )

    let data: any = null
    const text = await response.text()
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = null
      }
    }

    if (!response.ok) {
      const code =
        typeof data?.code === "string"
          ? data.code
          : response.status === 401
          ? "unauthorized"
          : response.status === 404
          ? "not_found"
          : "default"
      return {
        ok: false,
        status: response.status,
        error: {
          code,
          message:
            typeof data?.message === "string"
              ? data.message
              : response.statusText || "Request failed",
          status: response.status,
        },
      }
    }

    return { ok: true, status: response.status, data: data as T }
  } catch (error: any) {
    return {
      ok: false,
      status: 0,
      error: {
        code: "network",
        message: error?.message || "Network error",
        status: 0,
      },
    }
  }
}

async function fetchProductsByIds(
  productIds: string[]
): Promise<Record<string, AuctionProduct>> {
  const uniqueIds = Array.from(new Set(productIds.filter(Boolean)))
  if (!uniqueIds.length) return {}

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "x-publishable-api-key":
        process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY as string,
    }
    const response = await fetch(
      `${BACKEND_URL}/store/products${buildQuery({
        id: uniqueIds,
        limit: uniqueIds.length,
        fields:
          "id,title,handle,thumbnail,description,images.id,images.url,categories.id,categories.name,categories.handle,seller.id,seller.name,seller.handle,seller.store_status",
      })}`,
      {
        method: "GET",
        headers,
        cache: "no-store",
      }
    )
    if (!response.ok) return {}
    const data = (await response.json()) as { products?: any[] }
    const map: Record<string, AuctionProduct> = {}
    for (const product of data.products || []) {
      if (!product?.id) continue
      map[product.id] = {
        id: product.id,
        title: product.title || "",
        handle: product.handle || "",
        thumbnail: product.thumbnail || null,
        description: product.description || null,
        images: Array.isArray(product.images)
          ? product.images
              .filter((image: any) => image?.url)
              .map((image: any) => ({ id: image.id, url: image.url }))
          : [],
        categories: Array.isArray(product.categories)
          ? product.categories
              .filter((category: any) => category?.id)
              .map((category: any) => ({
                id: category.id,
                name: category.name || "",
                handle: category.handle || "",
              }))
          : [],
        seller: product.seller
          ? {
              id: product.seller.id,
              name: product.seller.name || "",
              handle: product.seller.handle || "",
            }
          : null,
      }
    }
    return map
  } catch {
    return {}
  }
}

export async function listAuctionCards(input?: {
  limit?: number
  offset?: number
}): Promise<
  AuctionApiResult<{ cards: AuctionCardView[]; count: number }>
> {
  const result = await auctionFetch<AuctionListResponse>("/store/auctions", {
    query: {
      limit: input?.limit ?? 100,
      offset: input?.offset ?? 0,
    },
  })
  if (!result.ok) return result

  const products = await fetchProductsByIds(
    result.data.auctions.map((auction) => auction.product_id)
  )
  const cards: AuctionCardView[] = result.data.auctions.map((auction) => ({
    ...auction,
    product: products[auction.product_id] ?? null,
  }))
  return {
    ok: true,
    status: result.status,
    data: { cards, count: result.data.count },
  }
}

export async function getAuctionProductsByIds(
  productIds: string[]
): Promise<Record<string, AuctionProduct>> {
  return fetchProductsByIds(productIds)
}

export async function getAuctionDetail(
  auctionId: string
): Promise<AuctionApiResult<AuctionDetail>> {
  return auctionFetch<AuctionDetailResponse>(
    `/store/auctions/${encodeURIComponent(auctionId)}`
  ).then((result) => {
    if (!result.ok) return result
    return {
      ok: true,
      status: result.status,
      data: result.data.auction,
    }
  })
}

export async function requestEntryFee(
  auctionId: string,
  transferReference: string
): Promise<AuctionApiResult<EntryFeeResponse>> {
  return auctionFetch<EntryFeeResponse>(
    `/store/auctions/${encodeURIComponent(auctionId)}/entry-fee`,
    {
      method: "POST",
      body: { transfer_reference: transferReference },
    }
  )
}

export async function placeBid(
  auctionId: string,
  amount: number,
  idempotencyKey: string
): Promise<AuctionApiResult<AuctionBidResponse>> {
  return auctionFetch<AuctionBidResponse>(
    `/store/auctions/${encodeURIComponent(auctionId)}/bids`,
    {
      method: "POST",
      body: { amount, idempotency_key: idempotencyKey },
    }
  )
}

export async function buyNow(
  auctionId: string
): Promise<AuctionApiResult<BuyNowResponse>> {
  return auctionFetch<BuyNowResponse>(
    `/store/auctions/${encodeURIComponent(auctionId)}/buy-now`,
    {
      method: "POST",
      body: {},
    }
  )
}

export async function confirmAuctionReceipt(
  auctionId: string
): Promise<AuctionApiResult<AuctionConfirmReceiptResponse>> {
  return auctionFetch<AuctionConfirmReceiptResponse>(
    `/store/auctions/${encodeURIComponent(auctionId)}/confirm-receipt`,
    {
      method: "POST",
      body: {},
    }
  )
}

export async function getMyBids(): Promise<AuctionApiResult<MyBidsResponse>> {
  return auctionFetch<MyBidsResponse>("/store/customers/me/bids", {
    query: { limit: 100, offset: 0 },
  })
}

export async function getMyEntryFees(): Promise<
  AuctionApiResult<MyEntryFeesResponse>
> {
  return auctionFetch<MyEntryFeesResponse>("/store/customers/me/entry-fees", {
    query: { limit: 100, offset: 0 },
  })
}

export async function getWinnerContact(
  auctionId: string
): Promise<AuctionApiResult<WinnerContactResponse>> {
  return auctionFetch<WinnerContactResponse>(
    `/store/auctions/${encodeURIComponent(auctionId)}/winner-contact`
  )
}

export async function openDispute(
  auctionId: string,
  input: { reason: string; evidence_text?: string; file_refs?: string[] }
): Promise<AuctionApiResult<DisputeResponse>> {
  return auctionFetch<DisputeResponse>(
    `/store/auctions/${encodeURIComponent(auctionId)}/disputes`,
    {
      method: "POST",
      body: {
        reason: input.reason,
        evidence_text: input.evidence_text ?? "",
        file_refs: input.file_refs ?? [],
      },
    }
  )
}
