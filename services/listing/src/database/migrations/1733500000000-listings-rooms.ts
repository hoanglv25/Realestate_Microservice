import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Số phòng ngủ `bedrooms`, số phòng tắm `bathrooms` (`RE.LISTING/API_Spec.md §6, §6.3`, v2.1, C32).
 * Một transaction (mặc định của TypeORM).
 *
 * 1. Hai cột `smallint` cho phép `NULL`, không mặc định: tin đã có là "chưa khai". CHECK `0..50` (`MAX_ROOMS`).
 * 2. Index B-tree cho bộ lọc `minBedrooms`, `minBathrooms` của route 11 (`non-functional-standards.md §1`).
 *
 * `down` bỏ index và cột (mất số đã khai).
 */
export class ListingsRooms1733500000000 implements MigrationInterface {
  name = 'ListingsRooms1733500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "listings"
        ADD COLUMN "bedrooms" smallint,
        ADD COLUMN "bathrooms" smallint,
        ADD CONSTRAINT "CK_listings_bedrooms" CHECK ("bedrooms" BETWEEN 0 AND 50),
        ADD CONSTRAINT "CK_listings_bathrooms" CHECK ("bathrooms" BETWEEN 0 AND 50)
    `);
    await queryRunner.query(
      `CREATE INDEX "ix_listings_bedrooms" ON "listings" ("bedrooms") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_listings_bathrooms" ON "listings" ("bathrooms") WHERE "deleted_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "ix_listings_bathrooms"`);
    await queryRunner.query(`DROP INDEX "ix_listings_bedrooms"`);
    await queryRunner.query(`
      ALTER TABLE "listings"
        DROP CONSTRAINT "CK_listings_bathrooms",
        DROP CONSTRAINT "CK_listings_bedrooms",
        DROP COLUMN "bathrooms",
        DROP COLUMN "bedrooms"
    `);
  }
}
