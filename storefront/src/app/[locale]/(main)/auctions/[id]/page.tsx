import type { Metadata } from "next"
import { headers } from "next/headers"
import { notFound } from "next/navigation"
import { AuctionDetailClient } from "@/components/auctions/AuctionDetailClient"
import {
  formatAuctionString,
  getAuctionStrings,
} from "@/lib/auction-strings"
import { isEndedOutcomeStatus } from "@/lib/auction-format"
import {
  getAuctionDetail,
  getAuctionProductsByIds,
  getWinnerContact,
} from "@/lib/data/auctions"
import { retrieveCustomer } from "@/lib/data/customer"
import { toHreflang } from "@/lib/helpers/hreflang"
import type { WinnerContact } from "@/types/auction"

const getBaseUrl = async () => {
  const headersList = await headers()
  const host = headersList.get("host")
  const protocol = headersList.get("x-forwarded-proto") || "https"
  return (
    process.env.NEXT_PUBLIC_BASE_URL || `${protocol}://${host}`
  ).replace(/\/$/, "")
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string; locale: string }>
}): Promise<Metadata> {
  const { id, locale } = await params
  const detailResult = await getAuctionDetail(id)
  if (!detailResult.ok) return {}

  const auction = detailResult.data
  const products = await getAuctionProductsByIds([auction.product_id])
  const product = products[auction.product_id] ?? null
  const strings = getAuctionStrings(locale)
  const baseUrl = await getBaseUrl()
  const canonical = `${baseUrl}/${locale}/auctions/${auction.id}`
  const siteName = process.env.NEXT_PUBLIC_SITE_NAME || "BidRoom"
  const title = product?.title
    ? formatAuctionString(strings.meta.auctionDetailTitle, {
        title: product.title,
      })
    : strings.meta.auctionListTitle
  const description = product?.title
    ? formatAuctionString(strings.meta.auctionDetailDescription, {
        title: product.title,
        seller:
          product.seller?.name || strings.meta.auctionDetailFallbackSeller,
      })
    : strings.meta.auctionListDescription
  const image = product?.thumbnail || `${baseUrl}/images/placeholder.svg`

  return {
    title,
    description,
    metadataBase: new URL(baseUrl),
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-video-preview": -1,
        "max-snippet": -1,
      },
    },
    alternates: {
      canonical,
      languages: {
        [toHreflang(locale)]: canonical,
        "x-default": canonical,
      },
    },
    openGraph: {
      title: `${title} | ${siteName}`,
      description,
      url: canonical,
      siteName,
      type: "website",
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          alt: product?.title || title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} | ${siteName}`,
      description,
      images: [image],
    },
  }
}

export default async function AuctionDetailPage({
  params,
}: {
  params: Promise<{ id: string; locale: string }>
}) {
  const { id, locale } = await params
  const detailResult = await getAuctionDetail(id)
  if (!detailResult.ok) {
    notFound()
  }

  const auction = detailResult.data
  const products = await getAuctionProductsByIds([auction.product_id])
  const product = products[auction.product_id] ?? null
  const customer = await retrieveCustomer()

  let winnerContact: WinnerContact | null = null
  if (
    customer &&
    isEndedOutcomeStatus(auction.status) &&
    [
      "ended",
      "winner_pending",
      "winner_confirmed",
      "shipped",
      "completed",
    ].includes(auction.status)
  ) {
    const contactResult = await getWinnerContact(auction.id)
    if (contactResult.ok) {
      winnerContact = contactResult.data.contact
    }
  }

  return (
    <main className="container">
      <AuctionDetailClient
        initialAuction={auction}
        product={product}
        locale={locale}
        customer={
          customer ? { id: customer.id, email: customer.email } : null
        }
        initialWinnerContact={winnerContact}
      />
    </main>
  )
}
