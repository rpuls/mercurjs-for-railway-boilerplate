import { useTranslation } from "react-i18next"
import { useNow } from "../hooks/use-now"
import { getCountdownParts } from "../utils"

type AuctionCountdownProps = {
  status: string
  startsAt: string
  endsAt: string
  variant?: "short" | "full"
}

export const AuctionCountdown = ({
  status,
  startsAt,
  endsAt,
  variant = "short",
}: AuctionCountdownProps) => {
  const { t } = useTranslation()
  const now = useNow(1000)
  const startsMs = new Date(startsAt).getTime()
  const endsMs = new Date(endsAt).getTime()

  if (status === "scheduled") {
    if (now >= startsMs) {
      return <>{t("auctions.countdown.startingNow")}</>
    }

    const parts = getCountdownParts(startsMs - now)

    if (variant === "full") {
      return <>{t("auctions.countdown.startsInFull", parts)}</>
    }
    if (parts.days > 0) {
      return <>{t("auctions.countdown.startsInDaysHours", parts)}</>
    }
    if (parts.hours > 0) {
      return <>{t("auctions.countdown.startsInHoursMinutes", parts)}</>
    }
    if (parts.minutes > 0) {
      return (
        <>
          {t("auctions.countdown.startsInMinutes", {
            minutes: parts.minutes,
            seconds: parts.seconds,
          })}
        </>
      )
    }
    return (
      <>{t("auctions.countdown.startsInSeconds", { seconds: parts.seconds })}</>
    )
  }

  if (status === "live") {
    if (now >= endsMs) {
      return <>{t("auctions.countdown.awaitingClose")}</>
    }

    const parts = getCountdownParts(endsMs - now)

    if (variant === "full") {
      return <>{t("auctions.countdown.endsInFull", parts)}</>
    }
    if (parts.days > 0) {
      return <>{t("auctions.countdown.daysHours", parts)}</>
    }
    if (parts.hours > 0) {
      return <>{t("auctions.countdown.hoursMinutes", parts)}</>
    }
    if (parts.minutes > 0) {
      return (
        <>
          {t("auctions.countdown.minutesSeconds", {
            minutes: parts.minutes,
            seconds: parts.seconds,
          })}
        </>
      )
    }
    return <>{t("auctions.countdown.seconds", { seconds: parts.seconds })}</>
  }

  return <>{t("auctions.countdown.ended")}</>
}
