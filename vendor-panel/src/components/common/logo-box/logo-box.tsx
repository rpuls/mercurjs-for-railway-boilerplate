import { clx } from "@medusajs/ui"

import { BidRoomWordmark } from "./bidroom-wordmark"

type LogoBoxProps = {
  className?: string
}

export const LogoBox = ({ className }: LogoBoxProps) => {
  return (
    <div
      className={clx(
        "relative flex items-center justify-center",
        className
      )}
    >
      <BidRoomWordmark size="lg" />
    </div>
  )
}
