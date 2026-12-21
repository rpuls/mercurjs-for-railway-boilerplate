import { StatusBadge } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { auctionStatusColor } from "../utils"

type AuctionStatusBadgeProps = {
  status: string
}

export const AuctionStatusBadge = ({ status }: AuctionStatusBadgeProps) => {
  const { t } = useTranslation()

  return (
    <StatusBadge color={auctionStatusColor(status)} className="text-nowrap">
      {t(`auctions.status.${status}` as any)}
    </StatusBadge>
  )
}
