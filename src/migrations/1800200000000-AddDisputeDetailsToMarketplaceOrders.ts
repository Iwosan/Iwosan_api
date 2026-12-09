import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration: Add dispute details to marketplace orders
 *
 * A dispute now carries the complainant's description, the IPFS CIDs of any
 * evidence files and the `evidence_hash` handed to `resolve_dispute`. The
 * resolution columns are filled from the contract's `settled` event.
 */
export class AddDisputeDetailsToMarketplaceOrders1800200000000 implements MigrationInterface {
  name = 'AddDisputeDetailsToMarketplaceOrders1800200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE marketplace_orders ADD COLUMN "disputeDescription" text;`);
    await queryRunner.query(
      `ALTER TABLE marketplace_orders ADD COLUMN "evidenceCids" jsonb NOT NULL DEFAULT '[]'::jsonb;`,
    );
    await queryRunner.query(
      `ALTER TABLE marketplace_orders ADD COLUMN "evidenceHash" varchar(64);`,
    );
    await queryRunner.query(
      `ALTER TABLE marketplace_orders ADD COLUMN "disputeResolvedAt" timestamptz;`,
    );
    await queryRunner.query(`ALTER TABLE marketplace_orders ADD COLUMN "disputeRelease" boolean;`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE marketplace_orders DROP COLUMN "disputeRelease", DROP COLUMN "disputeResolvedAt", DROP COLUMN "evidenceHash", DROP COLUMN "evidenceCids", DROP COLUMN "disputeDescription";`,
    );
  }
}
