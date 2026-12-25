import type { Metadata } from "next"
import { LoginForm, UserNavigation } from "@/components/molecules"
import { MyBidsView } from "@/components/auctions/MyBidsView"
import { getAuctionStrings } from "@/lib/auction-strings"
import {
  getAuctionDetail,
  getAuctionProductsByIds,
  getMyBids,
  getMyEntryFees,
} from "@/lib/data/auctions"
import { retrieveCustomer } from "@/lib/data/customer"
import type { PaymentArrangement } from "@/types/auction"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  const strings = getAuctionStrings(locale)
  return {
    title: strings.meta.myBidsTitle,
    robots: {
      index: false,
      follow: false,
      nocache: true,
      googleBot: {
        index: false,
        follow: false,
      },
    },
  }
}

export default async function MyBidsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  const user = await retrieveCustomer()

  if (!user) return <LoginForm />

  const strings = getAuctionStrings(locale)
  const [bidsResult, feesResult] = await Promise.all([
    getMyBids(),
    getMyEntryFees(),
  ])

  if (!bidsResult.ok && bidsResult.error.code === "unauthorized") {
    return <LoginForm />
  }

  const bids = bidsResult.ok ? bidsResult.data.bids : []
  const entryFees = feesResult.ok ? feesResult.data.entry_fee_payments : []

  const productIds = [
    ...bids.map((bid) => bid.auction.product_id),
    ...entryFees
      .map((fee) => fee.auction?.product_id)
      .filter((productId): productId is string => Boolean(productId)),
  ]
  const products = await getAuctionProductsByIds(productIds)

  const wonAuctionIds = Array.from(
    new Set(
      bids
        .filter((bid) => bid.state === "won")
        .map((bid) => bid.auction_id)
    )
  )

  const wonDetailsEntries = await Promise.all(
    wonAuctionIds.map(async (auctionId) => {
      const detailResult = await getAuctionDetail(auctionId)
      if (!detailResult.ok) {
        return [
          auctionId,
          {
            payment_arrangement: null as PaymentArrangement | null,
            shipping_fee: null as number | null,
          },
        ] as const
      }
      return [
        auctionId,
        {
          payment_arrangement: detailResult.data.payment_arrangement,
          shipping_fee: detailResult.data.shipping_fee,
        },
      ] as const
    })
  )
  const wonDetails = Object.fromEntries(wonDetailsEntries)

  return (
    <main className="container">
      <div className="grid grid-cols-1 md:grid-cols-4 mt-6 gap-5 md:gap-8">
        <UserNavigation />
        <div className="md:col-span-3 space-y-8">
          <h1 className="heading-md uppercase">{strings.myBids.title}</h1>
          <MyBidsView
            initialBids={bids}
            initialEntryFees={entryFees}
            products={products}
            wonDetails={wonDetails}
            locale={locale}
          />
        </div>
      </div>
    </main>
  )
}
