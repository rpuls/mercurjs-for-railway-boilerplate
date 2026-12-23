import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Stage A3 schema additions.
 *
 * `medusa db:generate auction` fails in this repo with
 * `TypeError [ERR_INVALID_ARG_TYPE]: The "path" argument must be of type string. Received undefined`
 * inside `Migrations.migrateSnapshotFile` (medusa-utils). This migration is
 * therefore written explicitly and `.snapshot-auction.json` is left untouched
 * rather than hand-edited.
 */
export class Migration20261222120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "auction" drop constraint if exists "auction_status_check";`
    )
    this.addSql(
      `alter table if exists "auction" add constraint "auction_status_check" check ("status" in ('draft', 'scheduled', 'live', 'ended', 'winner_pending', 'winner_confirmed', 'shipped', 'completed', 'no_sale', 'reserve_not_met', 'cancelled'));`
    )
    this.addSql(
      `alter table if exists "auction" add column if not exists "winner_deadline_at" timestamptz null;`
    )
    this.addSql(
      `alter table if exists "auction" add column if not exists "non_payer_customer_id" text null;`
    )
    this.addSql(
      `alter table if exists "auction" add column if not exists "non_payer_at" timestamptz null;`
    )
    this.addSql(
      `alter table if exists "auction" add column if not exists "shipped_at" timestamptz null;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_auction_non_payer_customer_id" ON "auction" ("non_payer_customer_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(`
      insert into "platform_setting" ("id", "key", "value", "created_at", "updated_at")
      values ('pset_bidder_suspension_threshold', 'bidder.suspension_threshold', '2'::jsonb, now(), now())
      on conflict do nothing;
    `)
  }

  override async down(): Promise<void> {
    this.addSql(
      `delete from "platform_setting" where "key" = 'bidder.suspension_threshold';`
    )
    this.addSql(
      `drop index if exists "IDX_auction_non_payer_customer_id";`
    )
    this.addSql(
      `alter table if exists "auction" drop column if exists "shipped_at";`
    )
    this.addSql(
      `alter table if exists "auction" drop column if exists "non_payer_at";`
    )
    this.addSql(
      `alter table if exists "auction" drop column if exists "non_payer_customer_id";`
    )
    this.addSql(
      `alter table if exists "auction" drop column if exists "winner_deadline_at";`
    )
    // Before reverting the status CHECK, map the new status back to an
    // existing one so no rows violate the old constraint.
    this.addSql(
      `update "auction" set "status" = 'winner_confirmed' where "status" = 'shipped';`
    )
    this.addSql(
      `alter table if exists "auction" drop constraint if exists "auction_status_check";`
    )
    this.addSql(
      `alter table if exists "auction" add constraint "auction_status_check" check ("status" in ('draft', 'scheduled', 'live', 'ended', 'winner_pending', 'winner_confirmed', 'completed', 'no_sale', 'reserve_not_met', 'cancelled'));`
    )
  }
}
