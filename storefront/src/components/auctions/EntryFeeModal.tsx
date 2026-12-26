"use client"

import { useState } from "react"
import { Button } from "@/components/atoms"
import { Modal } from "@/components/molecules"
import {
  formatAuctionString,
  getAuctionErrorMessage,
  getAuctionStrings,
} from "@/lib/auction-strings"
import { computeVatPortion, formatEgp } from "@/lib/auction-format"
import { requestEntryFee } from "@/lib/data/auctions"
import type { EntryFeeStatus } from "@/types/auction"

export const EntryFeeModal = ({
  auctionId,
  entryFee,
  status,
  locale,
  onStatusChange,
  onClose,
  onContinueToBid,
}: {
  auctionId: string
  entryFee: number
  status: EntryFeeStatus | null
  locale?: string
  onStatusChange: (status: EntryFeeStatus) => void
  onClose: () => void
  onContinueToBid: () => void
}) => {
  const strings = getAuctionStrings(locale)
  const [reference, setReference] = useState("")
  const [paymentReference, setPaymentReference] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    const trimmed = reference.trim()
    if (!trimmed) {
      setError(strings.errors.transfer_reference_required)
      return
    }
    setSubmitting(true)
    setError(null)
    const result = await requestEntryFee(auctionId, trimmed)
    setSubmitting(false)
    if (!result.ok) {
      setError(getAuctionErrorMessage(strings, result.error.code))
      return
    }
    const payment = result.data.entry_fee_payment
    setPaymentReference(payment.transfer_reference || trimmed)
    onStatusChange(payment.status)
  }

  const vatPortion = computeVatPortion(entryFee)

  return (
    <Modal heading={strings.entryFee.title} onClose={onClose}>
      <div className="px-4 pb-4 space-y-4">
        {(status === "confirmed" || status === "waived") && (
          <>
            <h3 className="heading-sm text-positive">
              {status === "waived"
                ? strings.entryFee.waivedTitle
                : strings.entryFee.confirmedTitle}
            </h3>
            <p className="text-md text-secondary">
              {status === "waived"
                ? strings.entryFee.waivedMessage
                : strings.entryFee.confirmedMessage}
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <Button className="w-full uppercase" onClick={onContinueToBid}>
                {strings.entryFee.continueToBid}
              </Button>
              <Button
                variant="tonal"
                className="w-full uppercase"
                onClick={onClose}
              >
                {strings.entryFee.close}
              </Button>
            </div>
          </>
        )}

        {status === "pending_confirmation" && (
          <>
            <h3 className="heading-sm text-primary">
              {strings.entryFee.pendingTitle}
            </h3>
            <p className="text-md text-secondary">
              {strings.entryFee.pendingMessage}
            </p>
            {paymentReference && (
              <p className="label-sm text-secondary">
                {formatAuctionString(strings.entryFee.pendingReference, {
                  reference: paymentReference,
                })}
              </p>
            )}
            <Button
              variant="tonal"
              className="w-full uppercase"
              onClick={onClose}
            >
              {strings.entryFee.close}
            </Button>
          </>
        )}

        {status === "refunded" && (
          <>
            <p className="text-md text-secondary">
              {strings.detail.entryFeeRefunded}
            </p>
            <Button
              variant="tonal"
              className="w-full uppercase"
              onClick={onClose}
            >
              {strings.entryFee.close}
            </Button>
          </>
        )}

        {!status && (
          <form onSubmit={submit} className="space-y-4">
            <p className="text-md text-secondary">{strings.entryFee.intro}</p>

            <div className="border rounded-sm p-4 space-y-1">
              <p className="label-sm text-secondary">
                {strings.entryFee.feeLabel}
              </p>
              <p className="heading-md text-primary">{formatEgp(entryFee)}</p>
              <p className="label-sm text-secondary">
                {formatAuctionString(strings.entryFee.vatIncluded, {
                  amount: formatEgp(vatPortion),
                })}
              </p>
              <p className="label-sm text-negative pt-1">
                {strings.entryFee.nonRefundable}
              </p>
            </div>

            <div className="border rounded-sm p-4 space-y-1">
              <p className="label-lg uppercase">
                {strings.entryFee.instructionsTitle}
              </p>
              <p className="text-md text-secondary">
                {strings.entryFee.instructions}
              </p>
            </div>

            <label className="label-sm block">
              <span>{strings.entryFee.referenceLabel}</span>
              <input
                type="text"
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                placeholder={strings.entryFee.referencePlaceholder}
                className="mt-2 w-full px-[16px] py-[12px] border rounded-sm bg-component-secondary focus:border-primary focus:outline-none focus:ring-0"
                disabled={submitting}
                required
              />
            </label>

            {error && <p className="label-md text-negative">{error}</p>}

            <Button
              type="submit"
              className="w-full uppercase py-3"
              size="large"
              loading={submitting}
              disabled={submitting}
            >
              {submitting
                ? strings.entryFee.submitting
                : strings.entryFee.submit}
            </Button>
          </form>
        )}
      </div>
    </Modal>
  )
}
