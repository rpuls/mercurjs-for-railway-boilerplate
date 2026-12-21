"use client"

import { useRef, useState } from "react"
import { Button } from "@/components/atoms"
import { Modal } from "@/components/molecules"
import {
  formatAuctionString,
  getAuctionErrorMessage,
  getAuctionStrings,
} from "@/lib/auction-strings"
import { formatEgp } from "@/lib/auction-format"
import { placeBid } from "@/lib/data/auctions"
import type { AuctionBidResponse, AuctionDetail } from "@/types/auction"

const generateIdempotencyKey = () => {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID()
  }
  return `bid_${Date.now()}_${Math.random().toString(36).slice(2)}`
}

export const BidModal = ({
  auction,
  locale,
  onSuccess,
  onClose,
  onRefresh,
  onEntryFeeRequired,
}: {
  auction: AuctionDetail
  locale?: string
  onSuccess: (response: AuctionBidResponse) => void
  onClose: () => void
  onRefresh: () => Promise<AuctionDetail | null>
  onEntryFeeRequired: () => void
}) => {
  const strings = getAuctionStrings(locale)
  const [amount, setAmount] = useState(String(auction.min_next_bid))
  const [step, setStep] = useState<"form" | "confirm">("form")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const attemptKeyRef = useRef<string | null>(null)

  const increment = Math.max(1, auction.increment || 1)
  const minNextBid = auction.min_next_bid

  const updateAmount = (value: string) => {
    setAmount(value)
    attemptKeyRef.current = null
    setError(null)
  }

  const applyQuickIncrement = (multiplier: number) => {
    updateAmount(String(minNextBid + multiplier * increment))
  }

  const review = (event: React.FormEvent) => {
    event.preventDefault()
    const parsed = Number(amount)
    if (!Number.isInteger(parsed) || parsed < minNextBid) {
      setError(
        formatAuctionString(strings.bidModal.invalidAmount, {
          min: formatEgp(minNextBid),
        })
      )
      return
    }
    setError(null)
    if (!attemptKeyRef.current) {
      attemptKeyRef.current = generateIdempotencyKey()
    }
    setStep("confirm")
  }

  const confirm = async () => {
    const parsed = Number(amount)
    if (!Number.isInteger(parsed) || parsed < minNextBid) {
      setStep("form")
      setError(
        formatAuctionString(strings.bidModal.invalidAmount, {
          min: formatEgp(minNextBid),
        })
      )
      return
    }
    if (!attemptKeyRef.current) {
      attemptKeyRef.current = generateIdempotencyKey()
    }
    const idempotencyKey = attemptKeyRef.current
    setSubmitting(true)
    setError(null)
    let result
    try {
      result = await placeBid(auction.id, parsed, idempotencyKey)
    } catch (requestError: any) {
      result = {
        ok: false as const,
        status: 0,
        error: {
          code: "network",
          message: requestError?.message || "Network error",
          status: 0,
        },
      }
    }
    setSubmitting(false)

    if (result.ok) {
      attemptKeyRef.current = null
      onSuccess(result.data)
      return
    }

    const code = result.error.code
    if (code === "bid_too_low") {
      attemptKeyRef.current = null
      const fresh = await onRefresh()
      const newMin = fresh?.min_next_bid ?? minNextBid
      setAmount(String(newMin))
      setStep("form")
      setError(
        formatAuctionString(strings.bidModal.bidTooLow, {
          min: formatEgp(newMin),
        })
      )
      return
    }

    if (code === "entry_fee_required") {
      attemptKeyRef.current = null
      onEntryFeeRequired()
      return
    }

    if (code === "own_listing") {
      attemptKeyRef.current = null
      setError(getAuctionErrorMessage(strings, code))
      return
    }

    if (code === "unauthorized") {
      attemptKeyRef.current = null
      setError(getAuctionErrorMessage(strings, code))
      return
    }

    if (code === "auction_not_live") {
      attemptKeyRef.current = null
      await onRefresh()
      setError(getAuctionErrorMessage(strings, code))
      return
    }

    if (
      result.status >= 400 &&
      result.status < 500 &&
      result.status !== 408 &&
      result.status !== 429
    ) {
      attemptKeyRef.current = null
      setError(getAuctionErrorMessage(strings, code))
      return
    }

    // Transient failure: keep the same idempotency key for a safe retry.
    setError(getAuctionErrorMessage(strings, code))
  }

  return (
    <Modal heading={strings.bidModal.title} onClose={onClose}>
      <div className="px-4 pb-4 space-y-4">
        <div className="border rounded-sm p-4 space-y-1">
          <p className="label-sm text-secondary">
            {formatAuctionString(strings.bidModal.currentPrice, {
              amount: formatEgp(auction.current_price),
            })}
          </p>
          <p className="label-md text-primary">
            {formatAuctionString(strings.bidModal.minNextBid, {
              amount: formatEgp(minNextBid),
            })}
          </p>
          <p className="label-sm text-secondary">
            {formatAuctionString(strings.bidModal.incrementHint, {
              amount: formatEgp(increment),
            })}
          </p>
        </div>

        {step === "form" ? (
          <form onSubmit={review} className="space-y-4">
            <label className="label-sm block">
              <span>{strings.bidModal.amountLabel}</span>
              <input
                type="number"
                inputMode="numeric"
                min={minNextBid}
                step={1}
                value={amount}
                onChange={(event) => updateAmount(event.target.value)}
                className="no-arrows-number-input mt-2 w-full px-[16px] py-[12px] border rounded-sm bg-component-secondary focus:border-primary focus:outline-none focus:ring-0"
                disabled={submitting}
              />
            </label>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="chip-wrapper !cursor-pointer"
                onClick={() => applyQuickIncrement(1)}
                disabled={submitting}
              >
                {formatAuctionString(strings.bidModal.quick1, {
                  amount: formatEgp(minNextBid + increment),
                })}
              </button>
              <button
                type="button"
                className="chip-wrapper !cursor-pointer"
                onClick={() => applyQuickIncrement(2)}
                disabled={submitting}
              >
                {formatAuctionString(strings.bidModal.quick2, {
                  amount: formatEgp(minNextBid + 2 * increment),
                })}
              </button>
              <button
                type="button"
                className="chip-wrapper !cursor-pointer"
                onClick={() => applyQuickIncrement(5)}
                disabled={submitting}
              >
                {formatAuctionString(strings.bidModal.quick5, {
                  amount: formatEgp(minNextBid + 5 * increment),
                })}
              </button>
            </div>

            {error && <p className="label-md text-negative">{error}</p>}

            <Button
              type="submit"
              className="w-full uppercase py-3"
              size="large"
              disabled={submitting}
            >
              {strings.bidModal.continue}
            </Button>
          </form>
        ) : (
          <div className="space-y-4">
            <p className="heading-md text-primary">
              {strings.bidModal.confirmTitle}
            </p>
            <p className="label-lg">
              {formatAuctionString(strings.bidModal.confirmAmount, {
                amount: formatEgp(Number(amount)),
              })}
            </p>
            <p className="label-md text-negative">
              {strings.bidModal.cannotRetract}
            </p>
            {error && <p className="label-md text-negative">{error}</p>}
            <div className="flex flex-col sm:flex-row gap-2">
              <Button
                type="button"
                variant="tonal"
                className="w-full uppercase"
                onClick={() => setStep("form")}
                disabled={submitting}
              >
                {strings.bidModal.back}
              </Button>
              <Button
                type="button"
                className="w-full uppercase"
                onClick={confirm}
                loading={submitting}
                disabled={submitting}
              >
                {submitting
                  ? strings.bidModal.submitting
                  : strings.bidModal.confirm}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
