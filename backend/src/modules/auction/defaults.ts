/**
 * Default values seeded into the `platform_setting` table.
 *
 * The spec fixes entry-fee defaults/bounds (50 / 20 / 200 EGP), duration bounds
 * (1-7 days) and VAT (14% included, computed by the caller). Values the spec
 * leaves as owner-configurable placeholders (tier prices, slot caps, dispute
 * refund days, base-listing-free default) use conservative placeholders here
 * and are editable by the owner in admin (Stage D).
 */
export const PLATFORM_SETTING_DEFAULTS = {
  "entry_fee.default": 50,
  "entry_fee.min": 20,
  "entry_fee.max": 200,
  "tier.price.1.per_auction": 150,
  "tier.price.1.24h": 150,
  "tier.price.1.72h": 300,
  "tier.price.1.7d": 600,
  "tier.price.2.per_auction": 100,
  "tier.price.2.24h": 100,
  "tier.price.2.72h": 200,
  "tier.price.2.7d": 400,
  "tier.price.3.per_auction": 50,
  "tier.price.3.24h": 50,
  "tier.price.3.72h": 100,
  "tier.price.3.7d": 200,
  "tier.slot_cap.1": 5,
  "tier.slot_cap.2": 10,
  "tier.slot_cap.3": 20,
  "dispute.refund_days": 7,
  "auction.duration.min_days": 1,
  "auction.duration.max_days": 7,
  "bidder.suspension_threshold": 2,
  "vendor.base_listing_free.default": false,
} as const

export type PlatformSettingKey = keyof typeof PLATFORM_SETTING_DEFAULTS
