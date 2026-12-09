import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration: Add marketplace listing images
 *
 * `images` holds the IPFS CIDs of a listing's photos (at most five). Existing
 * listings start with an empty gallery.
 */
export class AddImagesToMarketplaceListings1800100000000 implements MigrationInterface {
  name = 'AddImagesToMarketplaceListings1800100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE marketplace_listings ADD COLUMN "images" jsonb NOT NULL DEFAULT '[]'::jsonb;`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE marketplace_listings DROP COLUMN "images";`);
  }
}
