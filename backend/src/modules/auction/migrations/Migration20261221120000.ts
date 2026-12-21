import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261221120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`
      create table if not exists "ledger_entry" (
        "id" text not null,
        "type" text check ("type" in ('entry_fee', 'tier_fee', 'listing_fee', 'refund')) not null,
        "amount" integer not null,
        "vat_amount" integer not null,
        "status" text check ("status" in ('pending', 'confirmed', 'refunded', 'waived')) not null,
        "actor_type" text check ("actor_type" in ('customer', 'seller', 'admin')) not null,
        "actor_id" text not null,
        "source_type" text check ("source_type" in ('entry_fee_payment', 'tier_purchase', 'manual')) not null,
        "source_id" text not null,
        "transfer_reference" text null,
        "note" text null,
        "created_at" timestamptz not null default now(),
        "updated_at" timestamptz not null default now(),
        "deleted_at" timestamptz null,
        constraint "ledger_entry_pkey" primary key ("id")
      );
    `)
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ledger_entry_type" ON "ledger_entry" ("type") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ledger_entry_status" ON "ledger_entry" ("status") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ledger_entry_actor_type" ON "ledger_entry" ("actor_type") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ledger_entry_actor_id" ON "ledger_entry" ("actor_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ledger_entry_source_type" ON "ledger_entry" ("source_type") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ledger_entry_source_id" ON "ledger_entry" ("source_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ledger_entry_deleted_at" ON "ledger_entry" ("deleted_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "ledger_entry" cascade;`)
  }
}
