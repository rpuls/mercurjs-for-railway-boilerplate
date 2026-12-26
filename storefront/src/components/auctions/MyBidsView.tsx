"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Image from "next/image"
import LocalizedClientLink from "@/components/molecules/LocalizedLink/LocalizedLink"
import { Button } from "@/components/atoms"
import {
  formatAuctionString,
  getAuctionErrorMessage,
  getAuctionStrings,
  type AuctionStrings,
} from "@/lib/auction-strings"
import {
  auctionStatusLabel,
  formatEgp,
  paymentArrangementLabel,
} from "@/lib/auction-format"
import {
  confirmAuctionReceipt,
  getWinnerContact,
  openDispute,
} from "@/lib/data/auctions"
import type {
  AuctionProduct,
  AuctionStatus,
  EntryFeeStatus,
  MyBid,
  MyEntryFee,
  PaymentArrangement,
  WinnerContact,
} from "@/types/auction"

type WonDetail = {
  payment_arrangement: PaymentArrangement | null
  shipping_fee: number | null
}

const ProductThumb = ({
  product,
  fallback,
}: {
  product: AuctionProduct | null
  fallback: string
}) => {
  const title = product?.title || fallback
  return (
    <div className="relative w-20 h-20 shrink-0 bg-secondary rounded-xs overflow-hidden">
      {product?.thumbnail ? (
        <Image
          src={decodeURIComponent(product.thumbnail)}
          alt={title}
          width={80}
          height={80}
          className="object-cover w-full h-full"
        />
      ) : (
        <Image
          src="/images/placeholder.svg"
          alt={title}
          width={80}
          height={80}
          className="object-cover w-full h-full"
        />
      )}
    </div>
  )
}

const stateBadgeClasses = (state: MyBid["state"]) => {
  switch (state) {
    case "winning":
    case "won":
      return "bg-positive-secondary text-positive border-positive"
    case "outbid":
      return "bg-warning-secondary text-warning border-warning"
    default:
      return "bg-component-secondary text-secondary border-secondary"
  }
}

const stateLabel = (state: MyBid["state"], strings: AuctionStrings) => {
  switch (state) {
    case "winning":
      return strings.myBids.stateWinning
    case "outbid":
      return strings.myBids.stateOutbid
    case "won":
      return strings.myBids.stateWon
    default:
      return strings.myBids.stateLost
  }
}

const entryFeeStatusLabel = (
  status: EntryFeeStatus,
  strings: AuctionStrings
) => {
  switch (status) {
    case "pending_confirmation":
      return strings.myBids.entryFeeStatusPending
    case "confirmed":
      return strings.myBids.entryFeeStatusConfirmed
    case "refunded":
      return strings.myBids.entryFeeStatusRefunded
    case "waived":
      return strings.myBids.entryFeeStatusWaived
    default:
      return status
  }
}

const entryFeeStatusClasses = (status: EntryFeeStatus) => {
  switch (status) {
    case "confirmed":
      return "bg-positive-secondary text-positive border-positive"
    case "pending_confirmation":
      return "bg-warning-secondary text-warning border-warning"
    default:
      return "bg-component-secondary text-secondary border-secondary"
  }
}

const WonBidCard = ({
  bid,
  product,
  detail,
  locale,
  strings,
}: {
  bid: MyBid
  product: AuctionProduct | null
  detail: WonDetail | undefined
  locale?: string
  strings: AuctionStrings
}) => {
  const [contact, setContact] = useState<WinnerContact | null>(null)
  const [contactLoading, setContactLoading] = useState(false)
  const [contactError, setContactError] = useState<string | null>(null)
  const [reason, setReason] = useState("")
  const [evidence, setEvidence] = useState("")
  const [disputeSubmitting, setDisputeSubmitting] = useState(false)
  const [disputeOpened, setDisputeOpened] = useState(false)
  const [disputeNotice, setDisputeNotice] = useState<string | null>(null)
  const [disputeError, setDisputeError] = useState<string | null>(null)
  const [status, setStatus] = useState<AuctionStatus>(bid.auction.status)
  const [receiptSubmitting, setReceiptSubmitting] = useState(false)
  const [receiptError, setReceiptError] = useState<string | null>(null)
  const router = useRouter()

  const title = product?.title || strings.myBids.productFallback

  const confirmReceipt = async () => {
    if (receiptSubmitting) return
    setReceiptSubmitting(true)
    setReceiptError(null)
    const result = await confirmAuctionReceipt(bid.auction_id)
    setReceiptSubmitting(false)
    if (!result.ok) {
      setReceiptError(getAuctionErrorMessage(strings, result.error.code))
      return
    }
    setStatus(result.data.auction?.status ?? "completed")
    router.refresh()
  }

  const revealContact = async () => {
    setContactLoading(true)
    setContactError(null)
    const result = await getWinnerContact(bid.auction_id)
    setContactLoading(false)
    if (result.ok) {
      setContact(result.data.contact)
    } else {
      setContactError(strings.myBids.contactUnavailable)
    }
  }

  const submitDispute = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!reason) {
      setDisputeError(strings.errors.reason_required)
      return
    }
    setDisputeSubmitting(true)
    setDisputeError(null)
    const result = await openDispute(bid.auction_id, {
      reason,
      evidence_text: evidence,
      file_refs: [],
    })
    setDisputeSubmitting(false)
    if (result.ok) {
      setDisputeOpened(true)
      setDisputeNotice(strings.myBids.disputeOpened)
      return
    }
    if (result.error.code === "dispute_already_open") {
      setDisputeOpened(true)
      setDisputeNotice(strings.myBids.disputeAlreadyOpen)
      return
    }
    setDisputeError(getAuctionErrorMessage(strings, result.error.code))
  }

  return (
    <div className="border rounded-sm p-4 space-y-4">
      <div className="flex gap-4">
        <ProductThumb product={product} fallback={strings.myBids.productFallback} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <LocalizedClientLink
              href={`/auctions/${bid.auction_id}`}
              className="heading-sm text-primary underline underline-offset-4"
            >
              {title}
            </LocalizedClientLink>
            <span
              className={`inline-flex items-center px-2 py-1 label-sm leading-none border rounded-xs shrink-0 ${stateBadgeClasses(
                bid.state
              )}`}
            >
              {stateLabel(bid.state, strings)}
            </span>
          </div>
          <p className="label-md text-primary">
            {formatAuctionString(strings.myBids.yourBid, {
              amount: formatEgp(bid.amount),
            })}
          </p>
          <p className="label-sm text-secondary">
            {formatAuctionString(strings.myBids.currentPrice, {
              amount: formatEgp(bid.auction.current_price),
            })}
          </p>
          <p className="label-sm text-secondary">
            {strings.myBids.paymentArrangement}:{" "}
            {paymentArrangementLabel(detail?.payment_arrangement, strings)}
          </p>
          <p className="label-sm text-secondary">
            {strings.myBids.shippingFee}:{" "}
            {detail?.shipping_fee !== null &&
            detail?.shipping_fee !== undefined
              ? formatEgp(detail.shipping_fee)
              : strings.detail.noShippingFee}
          </p>
        </div>
      </div>

      <div className="border rounded-sm p-3 space-y-2">
        <p className="label-lg uppercase">{strings.myBids.auctionStatus}</p>
        <p className="label-md text-primary">
          {auctionStatusLabel(status, strings)}
        </p>
        {status === "shipped" && (
          <p className="label-md text-secondary">
            {strings.detail.shippedDetail}
          </p>
        )}
        {(status === "winner_confirmed" || status === "shipped") && (
          <div className="space-y-2">
            <Button
              type="button"
              className="uppercase"
              onClick={confirmReceipt}
              loading={receiptSubmitting}
              disabled={receiptSubmitting}
            >
              {receiptSubmitting
                ? strings.detail.confirmingReceipt
                : strings.detail.confirmReceipt}
            </Button>
            {receiptError && (
              <p className="label-md text-negative">{receiptError}</p>
            )}
          </div>
        )}
      </div>

      <div className="border rounded-sm p-3 space-y-2">
        <p className="label-lg uppercase">{strings.myBids.contactTitle}</p>
        {contact ? (
          <div className="space-y-1">
            <p className="label-md">
              {strings.detail.contactName}: {contact.name || "-"}
            </p>
            <p className="label-md">
              {strings.detail.contactEmail}: {contact.email || "-"}
            </p>
            <p className="label-md">
              {strings.detail.contactPhone}: {contact.phone || "-"}
            </p>
          </div>
        ) : (
          <>
            <Button
              type="button"
              variant="tonal"
              className="uppercase"
              onClick={revealContact}
              loading={contactLoading}
              disabled={contactLoading}
            >
              {contactLoading
                ? strings.myBids.revealing
                : strings.myBids.revealContact}
            </Button>
            {contactError && (
              <p className="label-md text-negative">{contactError}</p>
            )}
          </>
        )}
      </div>

      <div className="border rounded-sm p-3 space-y-3">
        <p className="label-lg uppercase">{strings.myBids.disputeTitle}</p>
        {disputeOpened ? (
          <p className="label-md text-positive">
            {disputeNotice || strings.myBids.disputeOpened}
          </p>
        ) : (
          <form onSubmit={submitDispute} className="space-y-3">
            <label className="label-sm block">
              <span>{strings.myBids.disputeReasonLabel}</span>
              <select
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                className="mt-2 w-full px-[16px] py-[12px] border rounded-sm bg-component-secondary focus:border-primary focus:outline-none focus:ring-0"
                disabled={disputeSubmitting}
              >
                <option value="">
                  {strings.myBids.disputeReasonPlaceholder}
                </option>
                <option value="item_not_as_described">
                  {strings.myBids.disputeReasonNotAsDescribed}
                </option>
                <option value="item_not_received">
                  {strings.myBids.disputeReasonNotReceived}
                </option>
                <option value="other">{strings.myBids.disputeReasonOther}</option>
              </select>
            </label>
            <label className="label-sm block">
              <span>{strings.myBids.disputeEvidenceLabel}</span>
              <textarea
                value={evidence}
                onChange={(event) => setEvidence(event.target.value)}
                rows={3}
                placeholder={strings.myBids.disputeEvidencePlaceholder}
                className="mt-2 w-full px-[16px] py-[12px] border rounded-sm bg-component-secondary focus:border-primary focus:outline-none focus:ring-0"
                disabled={disputeSubmitting}
              />
            </label>
            {disputeError && (
              <p className="label-md text-negative">{disputeError}</p>
            )}
            <Button
              type="submit"
              className="uppercase"
              loading={disputeSubmitting}
              disabled={disputeSubmitting}
            >
              {disputeSubmitting
                ? strings.myBids.disputeSubmitting
                : strings.myBids.disputeSubmit}
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}

// The API returns a row per bid, so a customer's earlier bids on an auction
// they are still winning can appear as separate "outbid" rows. Collapse to the
// best bid per auction for the Active / Won / Lost tabs.
const collapseBidsByAuction = (bids: MyBid[]): MyBid[] => {
  const best = new Map<string, MyBid>()
  for (const bid of bids) {
    const current = best.get(bid.auction_id)
    if (!current) {
      best.set(bid.auction_id, bid)
      continue
    }
    const bidIsLeading = bid.state === "winning" || bid.state === "won"
    const currentIsLeading =
      current.state === "winning" || current.state === "won"
    if (
      (bidIsLeading && !currentIsLeading) ||
      (bidIsLeading === currentIsLeading && bid.amount > current.amount)
    ) {
      best.set(bid.auction_id, bid)
    }
  }
  return Array.from(best.values())
}

export const MyBidsView = ({
  initialBids,
  initialEntryFees,
  products,
  wonDetails,
  locale,
}: {
  initialBids: MyBid[]
  initialEntryFees: MyEntryFee[]
  products: Record<string, AuctionProduct>
  wonDetails: Record<string, WonDetail>
  locale?: string
}) => {
  const strings = getAuctionStrings(locale)
  const [tab, setTab] = useState<"active" | "won" | "lost">("active")

  const groupedBids = collapseBidsByAuction(initialBids)
  const activeBids = groupedBids.filter(
    (bid) => bid.state === "winning" || bid.state === "outbid"
  )
  const wonBids = groupedBids.filter((bid) => bid.state === "won")
  const lostBids = groupedBids.filter((bid) => bid.state === "lost")

  const tabs: { key: "active" | "won" | "lost"; label: string; count: number }[] =
    [
      {
        key: "active",
        label: strings.myBids.tabActive,
        count: activeBids.length,
      },
      { key: "won", label: strings.myBids.tabWon, count: wonBids.length },
      {
        key: "lost",
        label: strings.myBids.tabLostEnded,
        count: lostBids.length,
      },
    ]

  const renderBidList = (
    bids: MyBid[],
    emptyMessage: string,
    allowWonCard: boolean
  ) => {
    if (!bids.length) {
      return (
        <p className="text-md text-secondary border rounded-sm p-6">
          {emptyMessage}
        </p>
      )
    }
    return (
      <div className="space-y-4">
        {bids.map((bid) => {
          const product = products[bid.auction.product_id] ?? null
          if (allowWonCard && bid.state === "won") {
            return (
              <WonBidCard
                key={bid.id}
                bid={bid}
                product={product}
                detail={wonDetails[bid.auction_id]}
                locale={locale}
                strings={strings}
              />
            )
          }
          const title = product?.title || strings.myBids.productFallback
          return (
            <div
              key={bid.id}
              className="border rounded-sm p-4 flex gap-4"
            >
              <ProductThumb
                product={product}
                fallback={strings.myBids.productFallback}
              />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <LocalizedClientLink
                    href={`/auctions/${bid.auction_id}`}
                    className="heading-sm text-primary underline underline-offset-4"
                  >
                    {title}
                  </LocalizedClientLink>
                  <span
                    className={`inline-flex items-center px-2 py-1 label-sm leading-none border rounded-xs shrink-0 ${stateBadgeClasses(
                      bid.state
                    )}`}
                  >
                    {stateLabel(bid.state, strings)}
                  </span>
                </div>
                <p className="label-md text-primary">
                  {formatAuctionString(strings.myBids.yourBid, {
                    amount: formatEgp(bid.amount),
                  })}
                </p>
                <p className="label-sm text-secondary">
                  {formatAuctionString(strings.myBids.currentPrice, {
                    amount: formatEgp(bid.auction.current_price),
                  })}
                </p>
                <p className="label-sm text-secondary">
                  {formatAuctionString(strings.myBids.bidCount, {
                    count: bid.auction.bid_count,
                  })}
                </p>
                <LocalizedClientLink
                  href={`/auctions/${bid.auction_id}`}
                  className="label-sm underline underline-offset-4 inline-block"
                >
                  {strings.myBids.viewAuction}
                </LocalizedClientLink>
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <p className="text-md text-secondary">{strings.myBids.subtitle}</p>

      <div>
        <div className="flex gap-4 border-b mb-4">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`capitalize px-2 pb-2 label-md ${
                tab === item.key
                  ? "border-b-2 border-primary font-bold"
                  : "text-secondary"
              }`}
            >
              {item.label} ({item.count})
            </button>
          ))}
        </div>

        {tab === "active" &&
          renderBidList(activeBids, strings.myBids.emptyActive, false)}
        {tab === "won" &&
          renderBidList(wonBids, strings.myBids.emptyWon, true)}
        {tab === "lost" &&
          renderBidList(lostBids, strings.myBids.emptyLost, false)}
      </div>

      <section className="space-y-4">
        <h2 className="heading-md uppercase">{strings.myBids.entryFeesTitle}</h2>
        {initialEntryFees.length === 0 ? (
          <p className="text-md text-secondary border rounded-sm p-6">
            {strings.myBids.entryFeesEmpty}
          </p>
        ) : (
          <div className="space-y-3">
            {initialEntryFees.map((fee) => {
              const product = fee.auction?.product_id
                ? products[fee.auction.product_id] ?? null
                : null
              const title = product?.title || strings.myBids.productFallback
              return (
                <div
                  key={fee.id}
                  className="border rounded-sm p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    {fee.auction ? (
                      <LocalizedClientLink
                        href={`/auctions/${fee.auction_id}`}
                        className="label-lg text-primary underline underline-offset-4"
                      >
                        {title}
                      </LocalizedClientLink>
                    ) : (
                      <p className="label-lg text-primary">{title}</p>
                    )}
                    <p className="label-md">
                      {formatAuctionString(strings.myBids.feeAmount, {
                        amount: formatEgp(fee.amount),
                      })}
                    </p>
                    <p className="label-sm text-secondary">
                      {formatAuctionString(strings.myBids.vatAmount, {
                        amount: formatEgp(fee.vat_amount),
                      })}
                    </p>
                    {fee.transfer_reference && (
                      <p className="label-sm text-secondary">
                        {formatAuctionString(strings.myBids.reference, {
                          reference: fee.transfer_reference,
                        })}
                      </p>
                    )}
                  </div>
                  <span
                    className={`inline-flex items-center px-2 py-1 label-sm leading-none border rounded-xs ${entryFeeStatusClasses(
                      fee.status
                    )}`}
                  >
                    {entryFeeStatusLabel(fee.status, strings)}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
