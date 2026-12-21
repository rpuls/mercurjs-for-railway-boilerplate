"use client"

import { useState } from "react"
import { Button } from "@/components/atoms"
import { Modal } from "@/components/molecules"
import {
  formatAuctionString,
  getAuctionErrorMessage,
  getAuctionStrings,
} from "@/lib/auction-strings"
import { formatEgp } from "@/lib/auction-format"
import { buyNow } from "@/lib/data/auctions"
import type { AuctionDetail, BuyNowResponse } from "@/types/auction"

export const BuyNowModal = ({
  auction,
  locale,
  onSuccess,
  onClose,
  onEntryFeeRequired,
  onRefresh,
}: {
  auction: AuctionDetail
  locale?: string
  onSuccess: (response: BuyNowResponse) => void
  onClose: () => void
  onEntryFeeRequired: () => void
  onRefresh: () => Promise<AuctionDetail | null>
}) => {
  const strings = getAuctionStrings(locale)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const price = auction.buy_now_price ?? 0

  const submit = async () => {
    setSubmitting(true)
    setError(null)
    const result = await buyNow(auction.id)
    setSubmitting(false)
    if (result.ok) {
      onSuccess(result.data)
      return
    }
    const code = result.error.code
    if (code === "entry_fee_required") {
      onEntryFeeRequired()
      return
    }
    if (code === "buy_now_unavailable") {
      await onRefresh()
      setError(strings.buyNow.unavailable)
      return
    }
    setError(getAuctionErrorMessage(strings, code))
  }

  return (
    <Modal heading={strings.buyNow.title} onClose={onClose}>
      <div className="px-4 pb-4 space-y-4">
        <p className="heading-sm text-primary">{strings.buyNow.heading}</p>
        <div className="border rounded-sm p-4 space-y-1">
          <p className="label-sm text-secondary">
            {strings.buyNow.priceLabel}
          </p>
          <p className="heading-md text-primary">{formatEgp(price)}</p>
        </div>
        <p className="label-sm text-secondary">
          {formatAuctionString(strings.buyNow.entryFeeNotice, {
            amount: formatEgp(auction.entry_fee),
          })}
        </p>
        <p className="label-md text-negative">{strings.buyNow.note}</p>
        {error && <p className="label-md text-negative">{error}</p>}
        <div className="flex flex-col sm:flex-row gap-2">
          <Button
            type="button"
            variant="tonal"
            className="w-full uppercase"
            onClick={onClose}
            disabled={submitting}
          >
            {strings.common.cancel}
          </Button>
          <Button
            type="button"
            className="w-full uppercase"
            onClick={submit}
            loading={submitting}
            disabled={submitting}
          >
            {submitting ? strings.buyNow.submitting : strings.buyNow.submit}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
