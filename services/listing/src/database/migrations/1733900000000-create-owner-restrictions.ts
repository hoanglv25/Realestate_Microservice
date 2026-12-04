import { MigrationInterface, QueryRunner } from 'typeorm';

/** Cờ chặn đăng tin của chủ trọ do cảnh cáo bảo trì (rental đẩy sang, 2026-12-03). */
export class CreateOwnerRestrictions1733900000000 implements MigrationInterface {
  name = 'CreateOwnerRestrictions1733900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "owner_restrictions" (
        "owner_id" uuid NOT NULL,
        "maintenance_blocked" boolean NOT NULL DEFAULT false,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_owner_restrictions" PRIMARY KEY ("owner_id")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "owner_restrictions"`);
  }
}
