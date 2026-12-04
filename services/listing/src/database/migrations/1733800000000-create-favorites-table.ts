import { MigrationInterface, QueryRunner } from 'typeorm';

/** Bảng lưu bất động sản yêu thích của người dùng (listing_favorites). */
export class CreateFavoritesTable1733800000000 implements MigrationInterface {
  name = 'CreateFavoritesTable1733800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "listing_favorites" (
        "user_id" uuid NOT NULL,
        "listing_id" uuid NOT NULL REFERENCES "listings"("id") ON DELETE CASCADE,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_listing_favorites" PRIMARY KEY ("user_id", "listing_id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "ix_listing_favorites_user_created"
        ON "listing_favorites" ("user_id", "created_at" DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "ix_listing_favorites_user_created"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "listing_favorites"`);
  }
}
