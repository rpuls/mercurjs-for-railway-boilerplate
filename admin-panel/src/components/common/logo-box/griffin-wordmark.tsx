import { clx } from "@medusajs/ui"

/**
 * Griffin wordmark (SVG master). Kept theme-aware: the black master is used on
 * light backgrounds and the white master on dark backgrounds. The intrinsic
 * aspect ratio (2121x1381) is preserved so the mark is never squashed, and the
 * sizing rule requires a minimum height of 42px.
 */
const WORDMARK_ASPECT = 2121 / 1381

type GriffinWordmarkProps = {
  /** Rendered height in px. Must stay >= 42 for legibility. */
  height?: number
  className?: string
  alt?: string
}

export const GriffinWordmark = ({
  height = 72,
  className,
  alt = "Griffin",
}: GriffinWordmarkProps) => {
  const width = Math.round(height * WORDMARK_ASPECT)

  return (
    <span className={clx("inline-flex items-center", className)}>
      <img
        src="/brand/griffin-wordmark-black.svg"
        alt={alt}
        width={width}
        height={height}
        className="block dark:hidden"
      />
      <img
        src="/brand/griffin-wordmark-white.svg"
        alt={alt}
        width={width}
        height={height}
        className="hidden dark:block"
      />
    </span>
  )
}
