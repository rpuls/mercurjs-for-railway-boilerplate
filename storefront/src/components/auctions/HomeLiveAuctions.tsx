import { listAuctionCards } from "@/lib/data/auctions"
import { AuctionsGrid } from "./AuctionsGrid"

export const HomeLiveAuctions = async ({ locale }: { locale: string }) => {
  const result = await listAuctionCards({ limit: 100 })
  if (!result.ok) return null

  const liveCards = result.data.cards.filter((card) => card.status === "live")
  if (!liveCards.length) return null

  return (
    <div className="px-4 lg:px-8 w-full">
      <AuctionsGrid initialCards={liveCards} locale={locale} variant="home" />
    </div>
  )
}
