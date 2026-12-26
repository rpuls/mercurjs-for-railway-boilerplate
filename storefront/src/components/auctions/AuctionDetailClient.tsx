"use client"

import { useEffect, useRef, useState } from "react"
import LocalizedClientLink from "@/components/molecules/LocalizedLink/LocalizedLink"
import { Button } from "@/components/atoms"
import { ProductGallery } from "@/components/organisms"
import {
  formatAuctionString,
  getAuctionErrorMessage,
  getAuctionStrings,
} from "@/lib/auction-strings"
import {
  auctionStatusLabel,
  extractCondition,
  formatEgp,
  formatRelativeTime,
  isEndedOutcomeStatus,
  paymentArrangementLabel,
} from "@/lib/auction-format"
import {
  confirmAuctionReceipt,
  getAuctionDetail,
  getWinnerContact,
} from "@/lib/data/auctions"
import { usePolling } from "@/hooks/usePolling"
import type {
  AuctionBidResponse,
  AuctionDetail,
  AuctionProduct,
  BuyNowResponse,
  EntryFeeStatus,
  WinnerContact,
} from "@/types/auction"
import { AuctionCountdown } from "./AuctionCountdown"
import { EntryFeeModal } from "./EntryFeeModal"
import { BidModal } from "./BidModal"
import { BuyNowModal } from "./BuyNowModal"
import { SignInModal } from "./SignInModal"

type ActiveModal = "signIn" | "entryFee" | "bid" | "buyNow" | null

export const AuctionDetailClient = ({
  initialAuction,
  product,
  locale,
  customer,
  initialWinnerContact,
}: {
  initialAuction: AuctionDetail
  product: AuctionProduct | null
  locale: string
  customer: { id: string; email?: string } | null
  initialWinnerContact: WinnerContact | null
}) => {
  const strings = getAuctionStrings(locale)
  const auctionId = initialAuction.id

  const [auction, setAuction] = useState<AuctionDetail>(initialAuction)
  const auctionRef = useRef<AuctionDetail>(initialAuction)
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [activeModal, setActiveModal] = useState<ActiveModal>(null)
  const [postEntryFeeAction, setPostEntryFeeAction] = useState<
    "bid" | "buyNow"
  >("bid")
  const [extendedFlash, setExtendedFlash] = useState(false)
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [lastBidAmount, setLastBidAmount] = useState<number | null>(null)
  const [winnerContact, setWinnerContact] = useState<WinnerContact | null>(
    initialWinnerContact
  )
  const [winnerIsCurrentUser, setWinnerIsCurrentUser] = useState(
    Boolean(initialWinnerContact)
  )
  const [confirmingReceipt, setConfirmingReceipt] = useState(false)
  const [receiptError, setReceiptError] = useState<string | null>(null)
  const contactLoadingRef = useRef(false)
  const contactStatusRef = useRef<string | null>(
    isEndedOutcomeStatus(initialAuction.status) ? initialAuction.status : null
  )

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    auctionRef.current = auction
  }, [auction])

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
    }
  }, [])

  const triggerExtendedFlash = () => {
    setExtendedFlash(true)
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
    flashTimerRef.current = setTimeout(() => setExtendedFlash(false), 5000)
  }

  const refreshWinnerContact = async () => {
    if (!customer || contactLoadingRef.current) return
    contactLoadingRef.current = true
    const result = await getWinnerContact(auctionId)
    contactLoadingRef.current = false
    if (result.ok) {
      setWinnerContact(result.data.contact)
      setWinnerIsCurrentUser(true)
    }
  }

  const refreshDetail = async (): Promise<AuctionDetail | null> => {
    const result = await getAuctionDetail(auctionId)
    if (!result.ok) return null
    const fresh = result.data
    const previous = auctionRef.current
    if (
      new Date(fresh.ends_at).getTime() >
      new Date(previous.ends_at).getTime()
    ) {
      triggerExtendedFlash()
    }
    auctionRef.current = fresh
    setAuction(fresh)
    return fresh
  }

  const shouldPoll = auction.status === "live" || auction.status === "scheduled"

  usePolling(
    async () => {
      const fresh = await refreshDetail()
      if (!fresh || !customer) return
      const winnerStatuses = [
        "ended",
        "winner_pending",
        "winner_confirmed",
        "shipped",
        "completed",
      ]
      if (
        winnerStatuses.includes(fresh.status) &&
        contactStatusRef.current !== fresh.status
      ) {
        contactStatusRef.current = fresh.status
        await refreshWinnerContact()
      }
    },
    shouldPoll,
    7000
  )

  const endsMs = new Date(auction.ends_at).getTime()
  const startsMs = new Date(auction.starts_at).getTime()
  const isScheduled = auction.status === "scheduled"
  const isLiveStatus = auction.status === "live"
  const isLiveOpen = isLiveStatus && nowMs < endsMs
  const endedAwaitingClose = isLiveStatus && nowMs >= endsMs
  const entryFeeStatus = (auction.my_entry_fee_status ??
    null) as EntryFeeStatus | null
  const buyNowAvailable =
    isLiveOpen &&
    auction.buy_now_price !== null &&
    auction.bid_count === 0

  const entryFeeBlocked =
    entryFeeStatus === "pending_confirmation" ||
    entryFeeStatus === "refunded"
  const entryFeeAllowsBidding =
    entryFeeStatus === "confirmed" || entryFeeStatus === "waived"

  const openBidFlow = () => {
    if (!customer) {
      setActiveModal("signIn")
      return
    }
    if (!isLiveOpen || entryFeeBlocked) return
    if (!entryFeeAllowsBidding) {
      setPostEntryFeeAction("bid")
      setActiveModal("entryFee")
      return
    }
    setActiveModal("bid")
  }

  const openBuyNowFlow = () => {
    if (!customer) {
      setActiveModal("signIn")
      return
    }
    if (!buyNowAvailable || entryFeeBlocked) return
    if (!entryFeeAllowsBidding) {
      setPostEntryFeeAction("buyNow")
      setActiveModal("entryFee")
      return
    }
    setActiveModal("buyNow")
  }

  const handleEntryFeeStatusChange = (status: EntryFeeStatus) => {
    setAuction((previous) => ({
      ...previous,
      my_entry_fee_status: status,
    }))
  }

  const handleBidSuccess = (response: AuctionBidResponse) => {
    setAuction((previous) => {
      const updated: AuctionDetail = {
        ...previous,
        current_price: response.current_price,
        ends_at: response.ends_at,
        bid_count: response.bid_count,
        buy_now_price: null,
        min_next_bid: response.current_price + (previous.increment || 0),
      }
      auctionRef.current = updated
      return updated
    })
    setLastBidAmount(response.bid?.amount ?? response.current_price)
    if (response.extended) triggerExtendedFlash()
    setActiveModal(null)
    void refreshDetail()
  }

  const handleBuyNowSuccess = async (response: BuyNowResponse) => {
    setAuction((previous) => {
      const updated: AuctionDetail = {
        ...previous,
        status: response.status,
        current_price: response.current_price,
        ends_at: response.ends_at,
        buy_now_price: null,
      }
      auctionRef.current = updated
      return updated
    })
    setWinnerIsCurrentUser(true)
    setActiveModal(null)
    await refreshDetail()
    await refreshWinnerContact()
  }

  const handleEntryFeeRequired = (action: "bid" | "buyNow") => {
    setPostEntryFeeAction(action)
    setActiveModal("entryFee")
    void refreshDetail()
  }

  const handleConfirmReceipt = async () => {
    if (confirmingReceipt) return
    setConfirmingReceipt(true)
    setReceiptError(null)
    const result = await confirmAuctionReceipt(auctionId)
    setConfirmingReceipt(false)
    if (!result.ok) {
      setReceiptError(getAuctionErrorMessage(strings, result.error.code))
      if (result.error.code === "invalid_auction_status") {
        await refreshDetail()
      }
      return
    }
    const nextStatus = result.data.auction?.status ?? "completed"
    setAuction((previous) => {
      const updated: AuctionDetail = {
        ...previous,
        status: nextStatus,
      }
      auctionRef.current = updated
      return updated
    })
    await refreshDetail()
  }

  const title = product?.title || strings.detail.productFallback
  const sellerName = product?.seller?.name || strings.detail.sellerFallback
  const condition = extractCondition(product?.description)
  const galleryImages = product?.images?.length
    ? product.images
    : product?.thumbnail
    ? [{ id: "thumbnail", url: product.thumbnail }]
    : []
  const returnPath = `/${locale}/auctions/${auctionId}`

  const renderWinnerContact = () => {
    if (!winnerIsCurrentUser) return null
    return (
      <div className="border rounded-sm p-4 space-y-1 bg-secondary">
        <h3 className="label-lg uppercase">{strings.detail.contactReveal}</h3>
        {winnerContact ? (
          <>
            <p className="label-md">
              {strings.detail.contactName}: {winnerContact.name || "-"}
            </p>
            <p className="label-md">
              {strings.detail.contactEmail}: {winnerContact.email || "-"}
            </p>
            <p className="label-md">
              {strings.detail.contactPhone}: {winnerContact.phone || "-"}
            </p>
          </>
        ) : (
          <p className="label-md text-secondary">
            {strings.detail.contactUnavailable}
          </p>
        )}
      </div>
    )
  }

  const renderOutcome = () => {
    const status = auction.status
    if (status === "ended") {
      return (
        <div className="border rounded-sm p-4 bg-secondary">
          <p className="label-lg uppercase">{strings.detail.winnerResult}</p>
          <p className="label-md">{strings.detail.ended}</p>
        </div>
      )
    }
    if (!isEndedOutcomeStatus(status)) return null

    const heading =
      status === "winner_pending" ||
      status === "winner_confirmed" ||
      status === "shipped" ||
      status === "completed"
        ? winnerIsCurrentUser
          ? strings.detail.youWon
          : strings.detail.winnerResult
        : auctionStatusLabel(status, strings)
    const detail =
      status === "winner_pending"
        ? strings.detail.winnerPending
        : status === "winner_confirmed"
        ? strings.detail.winnerConfirmed
        : status === "shipped"
        ? strings.detail.shippedDetail
        : status === "completed"
        ? strings.detail.completed
        : status === "cancelled"
        ? strings.detail.cancelled
        : status === "no_sale"
        ? strings.detail.noSale
        : status === "reserve_not_met"
        ? strings.detail.reserveNotMet
        : auctionStatusLabel(status, strings)

    return (
      <div className="border rounded-sm p-4 space-y-3 bg-secondary">
        <div>
          <p className="label-sm uppercase text-secondary">
            {auctionStatusLabel(status, strings)}
          </p>
          <p className="label-lg uppercase">{heading}</p>
          <p className="text-md text-secondary">{detail}</p>
          {winnerIsCurrentUser &&
            [
              "winner_pending",
              "winner_confirmed",
              "shipped",
              "completed",
            ].includes(status) && (
              <p className="label-md text-positive pt-1">
                {strings.detail.winnerPosition}
              </p>
            )}
        </div>
        {winnerIsCurrentUser &&
          [
            "winner_pending",
            "winner_confirmed",
            "shipped",
            "completed",
          ].includes(status) &&
          renderWinnerContact()}
        {winnerIsCurrentUser &&
          (status === "winner_confirmed" || status === "shipped") && (
            <div className="space-y-2">
              <Button
                type="button"
                className="w-full sm:w-auto uppercase"
                onClick={handleConfirmReceipt}
                loading={confirmingReceipt}
                disabled={confirmingReceipt}
              >
                {confirmingReceipt
                  ? strings.detail.confirmingReceipt
                  : strings.detail.confirmReceipt}
              </Button>
              {receiptError && (
                <p className="label-md text-negative">{receiptError}</p>
              )}
            </div>
          )}
      </div>
    )
  }

  const bidDisabled =
    !isLiveOpen ||
    (Boolean(customer) &&
      (entryFeeBlocked || (!isLiveOpen && !isScheduled)))

  const bidButtonLabel = isLiveOpen
    ? !customer
      ? strings.detail.signInToBid
      : strings.detail.placeBid
    : isScheduled
    ? strings.detail.biddingStartsSoon
    : endedAwaitingClose
    ? strings.detail.auctionEndedPending
    : auctionStatusLabel(auction.status, strings)

  const buyNowDisabled =
    !isLiveOpen || (Boolean(customer) && entryFeeBlocked)

  return (
    <div className="space-y-8">
      <LocalizedClientLink
        href="/auctions"
        className="label-md uppercase underline underline-offset-4"
      >
        {strings.detail.backToAuctions}
      </LocalizedClientLink>

      <div className="flex flex-col lg:flex-row gap-8">
        <div className="w-full lg:w-1/2">
          {galleryImages.length > 0 ? (
            <ProductGallery images={galleryImages} />
          ) : (
            <div className="border rounded-sm aspect-square flex items-center justify-center text-secondary label-md">
              {strings.detail.productFallback}
            </div>
          )}
        </div>

        <div className="w-full lg:w-1/2 space-y-4">
          <section className="border rounded-sm p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h1 className="heading-lg text-primary">{title}</h1>
              {(auction.tier_badge != null || auction.tier != null) && (
                <span className="inline-flex items-center justify-center px-2 py-1 label-sm leading-none text-action-on-primary bg-action rounded-xs uppercase">
                  {strings.card.featured}
                </span>
              )}
            </div>
            {condition && (
              <p className="label-md text-secondary">
                {strings.detail.condition}: {condition}
              </p>
            )}
            {product?.handle && (
              <LocalizedClientLink
                href={`/products/${product.handle}`}
                className="label-md underline underline-offset-4 inline-block"
              >
                {strings.detail.viewProduct}
              </LocalizedClientLink>
            )}
            <div className="border-t pt-3 space-y-1">
              <p className="label-md">
                <span className="text-secondary">
                  {strings.detail.seller}:{" "}
                </span>
                {product?.seller?.handle ? (
                  <LocalizedClientLink
                    href={`/sellers/${product.seller.handle}`}
                    className="underline underline-offset-4"
                  >
                    {sellerName}
                  </LocalizedClientLink>
                ) : (
                  sellerName
                )}
              </p>
              <p className="label-md">
                <span className="text-secondary">
                  {strings.detail.paymentArrangement}:{" "}
                </span>
                {paymentArrangementLabel(auction.payment_arrangement, strings)}
              </p>
              <p className="label-md">
                <span className="text-secondary">
                  {strings.detail.shippingFee}:{" "}
                </span>
                {auction.shipping_fee !== null &&
                auction.shipping_fee !== undefined
                  ? formatEgp(auction.shipping_fee)
                  : strings.detail.noShippingFee}
              </p>
            </div>
          </section>

          <section className="border rounded-sm p-4 space-y-3">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="label-sm text-secondary">
                  {strings.detail.currentPrice}
                </p>
                <p className="heading-md text-primary">
                  {formatEgp(auction.current_price)}
                </p>
              </div>
              <p className="label-sm text-secondary">
                {formatAuctionString(strings.detail.bidCount, {
                  count: auction.bid_count,
                })}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-b py-3">
              <div>
                <p className="label-sm text-secondary">
                  {strings.detail.minNextBid}
                </p>
                <p className="label-md text-primary">
                  {formatEgp(auction.min_next_bid)}
                </p>
              </div>
              <div>
                <p className="label-sm text-secondary">
                  {strings.detail.increment}
                </p>
                <p className="label-md text-primary">
                  {formatEgp(auction.increment)}
                </p>
              </div>
              <div>
                <p className="label-sm text-secondary">
                  {strings.detail.entryFee}
                </p>
                <p className="label-md text-primary">
                  {formatEgp(auction.entry_fee)}
                </p>
                <p className="label-sm text-secondary">
                  {strings.detail.vatIncluded}
                </p>
              </div>
              <div>
                <p className="label-sm text-secondary">
                  {isScheduled
                    ? strings.detail.startsIn
                    : isEndedOutcomeStatus(auction.status)
                    ? strings.detail.ended
                    : strings.detail.endsIn}
                </p>
                {isEndedOutcomeStatus(auction.status) ? (
                  <p className="label-md text-primary">
                    {auctionStatusLabel(auction.status, strings)}
                  </p>
                ) : (
                  <p className="label-md text-primary">
                    <AuctionCountdown
                      status={auction.status}
                      startsAt={auction.starts_at}
                      endsAt={auction.ends_at}
                      locale={locale}
                      variant="detail"
                    />
                  </p>
                )}
              </div>
            </div>

            {auction.anti_sniping_enabled && (
              <div className="flex flex-wrap items-center gap-2">
                <p className="label-sm text-secondary">
                  {strings.detail.antiSnipingNote}
                </p>
                {extendedFlash && (
                  <span className="chip-wrapper !cursor-default border-positive text-positive">
                    {strings.detail.extendedFlash}
                  </span>
                )}
              </div>
            )}

            {customer && entryFeeStatus === "pending_confirmation" && (
              <p className="label-md text-warning bg-warning-secondary rounded-sm p-3">
                {strings.detail.entryFeePending}
              </p>
            )}
            {customer && entryFeeStatus === "confirmed" && (
              <p className="label-md text-positive">
                {strings.detail.entryFeeConfirmed}
              </p>
            )}
            {customer && entryFeeStatus === "refunded" && (
              <p className="label-md text-negative">
                {strings.detail.entryFeeRefunded}
              </p>
            )}
            {customer && entryFeeStatus === "waived" && (
              <p className="label-md text-secondary">
                {strings.detail.entryFeeWaived}
              </p>
            )}
            {(!customer || entryFeeStatus === null) && isLiveOpen && (
              <p className="label-sm text-secondary">
                {strings.detail.entryFeeUnpaid}
              </p>
            )}

            {!isEndedOutcomeStatus(auction.status) && (
              <div className="flex flex-col sm:flex-row gap-2">
                <Button
                  type="button"
                  className="w-full uppercase py-3"
                  size="large"
                  onClick={openBidFlow}
                  disabled={bidDisabled}
                >
                  {bidButtonLabel}
                </Button>
                {buyNowAvailable && (
                  <Button
                    type="button"
                    variant="tonal"
                    className="w-full uppercase py-3"
                    size="large"
                    onClick={openBuyNowFlow}
                    disabled={buyNowDisabled}
                  >
                    {strings.detail.buyNow} ·{" "}
                    {formatEgp(auction.buy_now_price ?? 0)}
                  </Button>
                )}
              </div>
            )}

            {lastBidAmount !== null && isLiveOpen && (
              <div>
                {auction.current_price > lastBidAmount ? (
                  <p className="label-md text-negative">
                    {strings.detail.outbidNotice}
                  </p>
                ) : (
                  <p className="label-md text-positive">
                    {strings.detail.youAreHighest}
                  </p>
                )}
              </div>
            )}

            {(endedAwaitingClose || isEndedOutcomeStatus(auction.status)) && (
              <div className="space-y-3">
                {endedAwaitingClose && (
                  <div className="border rounded-sm p-4 bg-secondary">
                    <p className="label-lg uppercase">
                      {strings.detail.auctionEndedPending}
                    </p>
                  </div>
                )}
                {renderOutcome()}
              </div>
            )}
          </section>
        </div>
      </div>

      {product?.description && (
        <section className="border rounded-sm p-4">
          <h2 className="heading-sm uppercase mb-2">
            {strings.detail.productDetails}
          </h2>
          <div
            className="product-details"
            dangerouslySetInnerHTML={{ __html: product.description }}
          />
        </section>
      )}

      <section className="border rounded-sm p-4">
        <h2 className="heading-sm uppercase mb-3">
          {strings.detail.bidHistory}
        </h2>
        {auction.bids.length === 0 ? (
          <p className="label-md text-secondary">{strings.detail.noBidsYet}</p>
        ) : (
          <div className="divide-y">
            {auction.bids.map((bid) => (
              <div
                key={bid.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3"
              >
                <div>
                  <p className="label-md text-primary">{bid.bidder_label}</p>
                  <p className="label-sm text-secondary" suppressHydrationWarning>
                    {formatRelativeTime(bid.created_at, strings, nowMs)}
                  </p>
                </div>
                <p className="label-md font-medium text-primary">
                  {formatEgp(bid.amount)}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {activeModal === "signIn" && (
        <SignInModal
          locale={locale}
          returnPath={returnPath}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === "entryFee" && (
        <EntryFeeModal
          auctionId={auctionId}
          entryFee={auction.entry_fee}
          status={entryFeeStatus}
          locale={locale}
          onStatusChange={handleEntryFeeStatusChange}
          onClose={() => setActiveModal(null)}
          onContinueToBid={() => setActiveModal(postEntryFeeAction)}
        />
      )}

      {activeModal === "bid" && (
        <BidModal
          auction={auction}
          locale={locale}
          onSuccess={handleBidSuccess}
          onClose={() => setActiveModal(null)}
          onRefresh={refreshDetail}
          onEntryFeeRequired={() => handleEntryFeeRequired("bid")}
        />
      )}

      {activeModal === "buyNow" && (
        <BuyNowModal
          auction={auction}
          locale={locale}
          onSuccess={handleBuyNowSuccess}
          onClose={() => setActiveModal(null)}
          onEntryFeeRequired={() => handleEntryFeeRequired("buyNow")}
          onRefresh={refreshDetail}
        />
      )}
    </div>
  )
}
