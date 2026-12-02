import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration: add review fields to marketplace_listings
 *
 * Admins reviewing the verification queue record who reviewed a listing and
 * why it was rejected. Both columns are nullable: listings created before this
 * migration have no reviewer, and an approved listing has no rejection reason.
 */
export class AddMarketplaceListingReviewFields1800000000001 implements MigrationInterface {
  name = 'AddMarketplaceListingReviewFields1800000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE marketplace_listings ADD COLUMN "rejectionReason" text;`);
    await queryRunner.query(`ALTER TABLE marketplace_listings ADD COLUMN "reviewedBy" varchar;`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE marketplace_listings DROP COLUMN IF EXISTS "reviewedBy";`);
    await queryRunner.query(
      `ALTER TABLE marketplace_listings DROP COLUMN IF EXISTS "rejectionReason";`,
    );
  }
}
