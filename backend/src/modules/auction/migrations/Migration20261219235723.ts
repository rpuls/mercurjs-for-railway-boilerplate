import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261219235723 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "vendor_billing_profile" drop constraint if exists "vendor_billing_profile_seller_id_unique";`);
    this.addSql(`alter table if exists "platform_setting" drop constraint if exists "platform_setting_key_unique";`);
    this.addSql(`alter table if exists "bid" drop constraint if exists "bid_idempotency_key_unique";`);
    this.addSql(`create table if not exists "auction" ("id" text not null, "product_id" text not null, "seller_id" text not null, "status" text check ("status" in ('draft', 'scheduled', 'live', 'ended', 'winner_pending', 'winner_confirmed', 'completed', 'no_sale', 'reserve_not_met', 'cancelled')) not null default 'draft', "starting_price" integer not null, "reserve_price" integer null, "buy_now_price" integer null, "increment_mode" text check ("increment_mode" in ('tiered', 'custom')) not null default 'tiered', "custom_increment" integer null, "entry_fee" integer not null, "starts_at" timestamptz not null, "ends_at" timestamptz not null, "original_ends_at" timestamptz not null, "extension_seconds_used" integer not null default 0, "anti_sniping_enabled" boolean not null default true, "payment_arrangement" text check ("payment_arrangement" in ('prepaid', 'cod', 'either')) not null, "shipping_fee" integer null, "winner_customer_id" text null, "winner_bid_id" text null, "second_chance_customer_id" text null, "second_chance_expires_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "auction_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_auction_product_id" ON "auction" ("product_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_auction_seller_id" ON "auction" ("seller_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_auction_winner_customer_id" ON "auction" ("winner_customer_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_auction_deleted_at" ON "auction" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "bid" ("id" text not null, "auction_id" text not null, "customer_id" text not null, "amount" integer not null, "idempotency_key" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "bid_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_bid_auction_id" ON "bid" ("auction_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_bid_customer_id" ON "bid" ("customer_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_bid_idempotency_key_unique" ON "bid" ("idempotency_key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_bid_deleted_at" ON "bid" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "dispute" ("id" text not null, "auction_id" text not null, "opened_by" text check ("opened_by" in ('buyer', 'vendor')) not null, "reason" text not null, "evidence" jsonb null, "status" text check ("status" in ('open', 'upheld', 'rejected', 'resolved')) not null default 'open', "decided_by" text null, "decision_note" text null, "refund_due_at" timestamptz null, "resolved_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "dispute_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_dispute_auction_id" ON "dispute" ("auction_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_dispute_deleted_at" ON "dispute" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "entry_fee_payment" ("id" text not null, "auction_id" text not null, "customer_id" text not null, "amount" integer not null, "vat_amount" integer not null, "status" text check ("status" in ('pending_confirmation', 'confirmed', 'refunded', 'waived')) not null default 'pending_confirmation', "transfer_reference" text null, "confirmed_by" text null, "confirmed_at" timestamptz null, "refund_reason" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "entry_fee_payment_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_entry_fee_payment_auction_id" ON "entry_fee_payment" ("auction_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_entry_fee_payment_customer_id" ON "entry_fee_payment" ("customer_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_entry_fee_payment_deleted_at" ON "entry_fee_payment" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "platform_setting" ("id" text not null, "key" text not null, "value" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "platform_setting_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_platform_setting_key_unique" ON "platform_setting" ("key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_platform_setting_deleted_at" ON "platform_setting" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "tier_purchase" ("id" text not null, "seller_id" text not null, "product_id" text null, "auction_id" text null, "tier" integer not null, "duration_kind" text not null, "price" integer not null, "status" text check ("status" in ('requested', 'paid_confirmed', 'active', 'queued', 'expired', 'revoked', 'refunded')) not null default 'requested', "starts_at" timestamptz null, "ends_at" timestamptz null, "queue_position" integer null, "assigned_by" text check ("assigned_by" in ('vendor', 'owner')) not null, "transfer_reference" text null, "confirmed_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "tier_purchase_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_tier_purchase_seller_id" ON "tier_purchase" ("seller_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_tier_purchase_product_id" ON "tier_purchase" ("product_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_tier_purchase_auction_id" ON "tier_purchase" ("auction_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_tier_purchase_deleted_at" ON "tier_purchase" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "vendor_billing_profile" ("id" text not null, "seller_id" text not null, "base_listing_free" boolean not null default false, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "vendor_billing_profile_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_vendor_billing_profile_seller_id_unique" ON "vendor_billing_profile" ("seller_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_vendor_billing_profile_deleted_at" ON "vendor_billing_profile" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "auction" cascade;`);

    this.addSql(`drop table if exists "bid" cascade;`);

    this.addSql(`drop table if exists "dispute" cascade;`);

    this.addSql(`drop table if exists "entry_fee_payment" cascade;`);

    this.addSql(`drop table if exists "platform_setting" cascade;`);

    this.addSql(`drop table if exists "tier_purchase" cascade;`);

    this.addSql(`drop table if exists "vendor_billing_profile" cascade;`);
  }

}
