import { clx } from "@medusajs/ui"

import { GriffinWordmark } from "./griffin-wordmark"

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
      <GriffinWordmark height={64} />
    </div>
  )
}
