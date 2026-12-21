import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261219235801 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "tier_purchase" add constraint "tier_purchase_tier_check" check ("tier" in (1, 2, 3));`
    )
    this.addSql(
      `alter table if exists "tier_purchase" add constraint "tier_purchase_duration_kind_check" check ("duration_kind" in ('per_auction', '24h', '72h', '7d'));`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "tier_purchase" drop constraint if exists "tier_purchase_duration_kind_check";`
    )
    this.addSql(
      `alter table if exists "tier_purchase" drop constraint if exists "tier_purchase_tier_check";`
    )
  }
}
