import { clx } from "@medusajs/ui"

/**
 * BidRoom has no logo kit yet, so the brand is rendered as a plain text
 * wordmark in the panel's existing font. No mark is invented.
 */
type BidRoomWordmarkProps = {
  className?: string
  size?: "md" | "lg"
}

export const BidRoomWordmark = ({
  className,
  size = "lg",
}: BidRoomWordmarkProps) => {
  return (
    <span
      className={clx(
        "text-ui-fg-base font-bold tracking-tight",
        size === "lg" ? "text-4xl" : "text-2xl",
        className
      )}
    >
      BidRoom
    </span>
  )
}
