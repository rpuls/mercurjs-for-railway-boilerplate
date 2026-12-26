"use client"

import { useEffect, useState } from "react"
import { getAuctionStrings } from "@/lib/auction-strings"
import {
  auctionStatusLabel,
  formatCountdown,
  getCountdownParts,
  isEndedOutcomeStatus,
} from "@/lib/auction-format"

export const AuctionCountdown = ({
  status,
  startsAt,
  endsAt,
  locale,
  variant = "card",
  className = "",
}: {
  status: string
  startsAt: string
  endsAt: string
  locale?: string
  variant?: "card" | "detail"
  className?: string
}) => {
  const strings = getAuctionStrings(locale)
  const [now, setNow] = useState<number>(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  if (status === "scheduled") {
    const startsMs = new Date(startsAt).getTime()
    if (now >= startsMs) {
      return (
        <span className={className} suppressHydrationWarning>
          {strings.detail.biddingStartsSoon}
        </span>
      )
    }
    const parts = getCountdownParts(startsMs, now)
    return (
      <span className={className} suppressHydrationWarning>
        {strings.detail.startsIn} {formatCountdown(parts, strings)}
      </span>
    )
  }

  if (status === "live") {
    const endsMs = new Date(endsAt).getTime()
    if (now >= endsMs) {
      return (
        <span className={className} suppressHydrationWarning>
          {variant === "detail"
            ? strings.detail.auctionEndedPending
            : strings.card.endedPending}
        </span>
      )
    }
    const parts = getCountdownParts(endsMs, now)
    return (
      <span className={className} suppressHydrationWarning>
        {strings.detail.endsIn} {formatCountdown(parts, strings)}
      </span>
    )
  }

  if (isEndedOutcomeStatus(status)) {
    return (
      <span className={className} suppressHydrationWarning>
        {auctionStatusLabel(status, strings)}
      </span>
    )
  }

  return null
}
