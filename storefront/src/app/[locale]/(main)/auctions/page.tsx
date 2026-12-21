import type { Metadata } from "next"
import { headers } from "next/headers"
import { getAuctionStrings } from "@/lib/auction-strings"
import { listAuctionCards } from "@/lib/data/auctions"
import { toHreflang } from "@/lib/helpers/hreflang"
import { AuctionsGrid } from "@/components/auctions/AuctionsGrid"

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
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  const strings = getAuctionStrings(locale)
  const baseUrl = await getBaseUrl()
  const canonical = `${baseUrl}/${locale}/auctions`
  const siteName = process.env.NEXT_PUBLIC_SITE_NAME || "BidRoom"
  const title = strings.meta.auctionListTitle
  const description = strings.meta.auctionListDescription

  return {
    title,
    description,
    metadataBase: new URL(baseUrl),
    robots: {
      index: true,
      follow: true,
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
          url: `${baseUrl}/images/hero/phones-hero.jpg`,
          width: 1152,
          height: 864,
          alt: siteName,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} | ${siteName}`,
      description,
      images: [`${baseUrl}/images/hero/phones-hero.jpg`],
    },
  }
}

export default async function AuctionsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  const strings = getAuctionStrings(locale)
  const result = await listAuctionCards({ limit: 100 })
  const cards = result.ok ? result.data.cards : []

  return (
    <main className="container">
      <h1 className="heading-xl uppercase">{strings.auctionsPage.title}</h1>
      <p className="text-md text-secondary mt-2 mb-6 max-w-2xl">
        {strings.auctionsPage.subtitle}
      </p>
      <AuctionsGrid initialCards={cards} locale={locale} variant="page" />
    </main>
  )
}
