import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration: Create training_attempts and training_certificates
 *
 * Quiz attempts and certificates for personnel training (equipment sales,
 * drug sales and first aid). One certificate per user and course; passing
 * again renews it.
 */
export class CreateTrainingTables1800000000000 implements MigrationInterface {
  name = 'CreateTrainingTables1800000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS training_attempts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "userId" varchar NOT NULL,
        "courseId" varchar NOT NULL,
        score integer NOT NULL,
        passed boolean NOT NULL,
        answers jsonb NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      );
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_training_attempts_userId" ON training_attempts ("userId");`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_training_attempts_courseId" ON training_attempts ("courseId");`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS training_certificates (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "userId" varchar NOT NULL,
        "courseId" varchar NOT NULL,
        track varchar NOT NULL,
        "holderName" varchar NOT NULL,
        score integer NOT NULL,
        "issuedAt" timestamptz NOT NULL,
        "expiresAt" timestamptz NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_training_certificates_user_course" UNIQUE ("userId", "courseId")
      );
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_training_certificates_userId" ON training_certificates ("userId");`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS training_certificates;`);
    await queryRunner.query(`DROP TABLE IF EXISTS training_attempts;`);
  }
}
