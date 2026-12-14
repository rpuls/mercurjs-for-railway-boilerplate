import { clx } from "@medusajs/ui"

/**
 * "Powered by Griffin" attribution using the stacked lockup from the Griffin
 * kit. Theme-aware: the black lockup is used on light backgrounds and the
 * white lockup on dark backgrounds. Intrinsic aspect ratio (760x579) is
 * preserved so the lockup is never squashed or cropped.
 */
const STACKED_ASPECT = 760 / 579

type PoweredByGriffinProps = {
  /** Rendered height in px. */
  height?: number
  className?: string
  alt?: string
}

export const PoweredByGriffin = ({
  height = 88,
  className,
  alt = "Powered by Griffin",
}: PoweredByGriffinProps) => {
  const width = Math.round(height * STACKED_ASPECT)

  return (
    <span
      className={clx("inline-flex items-center", className)}
      title={alt}
    >
      <img
        src="/brand/griffin-powered-by-stacked-black.png"
        alt={alt}
        width={width}
        height={height}
        className="block dark:hidden"
      />
      <img
        src="/brand/griffin-powered-by-stacked-white.png"
        alt={alt}
        width={width}
        height={height}
        className="hidden dark:block"
      />
    </span>
  )
}
