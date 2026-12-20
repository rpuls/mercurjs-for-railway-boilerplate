import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261219235800 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`
      insert into "platform_setting" ("id", "key", "value", "created_at", "updated_at") values
        ('pset_entry_fee_default', 'entry_fee.default', '50'::jsonb, now(), now()),
        ('pset_entry_fee_min', 'entry_fee.min', '20'::jsonb, now(), now()),
        ('pset_entry_fee_max', 'entry_fee.max', '200'::jsonb, now(), now()),
        ('pset_tier_price_1_per_auction', 'tier.price.1.per_auction', '150'::jsonb, now(), now()),
        ('pset_tier_price_1_24h', 'tier.price.1.24h', '150'::jsonb, now(), now()),
        ('pset_tier_price_1_72h', 'tier.price.1.72h', '300'::jsonb, now(), now()),
        ('pset_tier_price_1_7d', 'tier.price.1.7d', '600'::jsonb, now(), now()),
        ('pset_tier_price_2_per_auction', 'tier.price.2.per_auction', '100'::jsonb, now(), now()),
        ('pset_tier_price_2_24h', 'tier.price.2.24h', '100'::jsonb, now(), now()),
        ('pset_tier_price_2_72h', 'tier.price.2.72h', '200'::jsonb, now(), now()),
        ('pset_tier_price_2_7d', 'tier.price.2.7d', '400'::jsonb, now(), now()),
        ('pset_tier_price_3_per_auction', 'tier.price.3.per_auction', '50'::jsonb, now(), now()),
        ('pset_tier_price_3_24h', 'tier.price.3.24h', '50'::jsonb, now(), now()),
        ('pset_tier_price_3_72h', 'tier.price.3.72h', '100'::jsonb, now(), now()),
        ('pset_tier_price_3_7d', 'tier.price.3.7d', '200'::jsonb, now(), now()),
        ('pset_tier_slot_cap_1', 'tier.slot_cap.1', '5'::jsonb, now(), now()),
        ('pset_tier_slot_cap_2', 'tier.slot_cap.2', '10'::jsonb, now(), now()),
        ('pset_tier_slot_cap_3', 'tier.slot_cap.3', '20'::jsonb, now(), now()),
        ('pset_dispute_refund_days', 'dispute.refund_days', '7'::jsonb, now(), now()),
        ('pset_auction_duration_min_days', 'auction.duration.min_days', '1'::jsonb, now(), now()),
        ('pset_auction_duration_max_days', 'auction.duration.max_days', '7'::jsonb, now(), now()),
        ('pset_vendor_base_listing_free_default', 'vendor.base_listing_free.default', 'false'::jsonb, now(), now())
      on conflict do nothing;
    `)
  }

  override async down(): Promise<void> {
    this.addSql(`
      delete from "platform_setting"
      where "key" in (
        'entry_fee.default',
        'entry_fee.min',
        'entry_fee.max',
        'tier.price.1.per_auction',
        'tier.price.1.24h',
        'tier.price.1.72h',
        'tier.price.1.7d',
        'tier.price.2.per_auction',
        'tier.price.2.24h',
        'tier.price.2.72h',
        'tier.price.2.7d',
        'tier.price.3.per_auction',
        'tier.price.3.24h',
        'tier.price.3.72h',
        'tier.price.3.7d',
        'tier.slot_cap.1',
        'tier.slot_cap.2',
        'tier.slot_cap.3',
        'dispute.refund_days',
        'auction.duration.min_days',
        'auction.duration.max_days',
        'vendor.base_listing_free.default'
      );
    `)
  }
}
