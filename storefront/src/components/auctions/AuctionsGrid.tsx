"use client"

import { useState } from "react"
import LocalizedClientLink from "@/components/molecules/LocalizedLink/LocalizedLink"
import { getAuctionStrings } from "@/lib/auction-strings"
import { listAuctionCards } from "@/lib/data/auctions"
import { usePolling } from "@/hooks/usePolling"
import type { AuctionCardView } from "@/types/auction"
import { AuctionCard } from "./AuctionCard"

const sortPageCards = (cards: AuctionCardView[]) => {
  const live = cards.filter((card) => card.status === "live")
  const scheduled = cards.filter((card) => card.status === "scheduled")
  const ended = cards.filter(
    (card) => card.status !== "live" && card.status !== "scheduled"
  )
  return [...live, ...scheduled, ...ended]
}

export const AuctionsGrid = ({
  initialCards,
  locale,
  variant,
}: {
  initialCards: AuctionCardView[]
  locale?: string
  variant: "home" | "page"
}) => {
  const strings = getAuctionStrings(locale)
  const [cards, setCards] = useState<AuctionCardView[]>(initialCards)

  usePolling(
    async () => {
      const result = await listAuctionCards({ limit: 100 })
      if (result.ok) {
        setCards(result.data.cards)
      }
    },
    true,
    7000
  )

  let visibleCards = cards
  if (variant === "home") {
    visibleCards = cards
      .filter((card) => card.status === "live")
      .slice(0, 8)
    if (!visibleCards.length) return null
  } else {
    visibleCards = sortPageCards(cards)
  }

  if (variant === "home") {
    return (
      <section className="py-8 w-full">
        <div className="flex items-center justify-between mb-6 gap-4">
          <h2 className="heading-lg font-bold tracking-tight uppercase">
            {strings.home.liveAuctions}
          </h2>
          <LocalizedClientLink
            href="/auctions"
            className="label-md uppercase underline underline-offset-4 whitespace-nowrap"
            aria-label={strings.home.viewAllAria}
          >
            {strings.home.viewAll}
          </LocalizedClientLink>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {visibleCards.map((auction) => (
            <AuctionCard key={auction.id} auction={auction} locale={locale} />
          ))}
        </div>
      </section>
    )
  }

  if (!visibleCards.length) {
    return (
      <div className="text-center w-full my-12 border rounded-sm p-8">
        <h2 className="uppercase text-primary heading-lg">
          {strings.auctionsPage.emptyTitle}
        </h2>
        <p className="mt-3 text-md text-secondary">
          {strings.auctionsPage.emptyBody}
        </p>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {visibleCards.map((auction) => (
        <AuctionCard key={auction.id} auction={auction} locale={locale} />
      ))}
    </div>
  )
}
