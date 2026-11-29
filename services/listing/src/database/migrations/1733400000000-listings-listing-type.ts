import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Loại tin `listing_type` (`RE.LISTING/API_Spec.md §6, §6.2`, v2.0, C31). Một transaction (mặc định của TypeORM).
 *
 * 1. Thêm `listing_type` `NOT NULL DEFAULT 'RENT'` + CHECK: mọi tin đã có thành tin cho thuê, không đổi dữ liệu khác.
 * 2. Cọc cho phép `NULL`; thay CHECK `> 0` bằng `CK_listings_deposit_by_type`: `RENT` có cọc > 0, `SALE` không có cọc.
 * 3. `ix_listings_type` cho bộ lọc `listingType` của route 11 (`non-functional-standards.md §1`).
 *
 * `down` XÓA CỨNG tin `SALE` cùng ảnh (chỉ dữ liệu dev, như §6.1 bước 3) vì cột cọc phải `NOT NULL` lại.
 * Object trên S3 của ảnh bị xóa nằm lại (như tech-debt #14).
 */
export class ListingsListingType1733400000000 implements MigrationInterface {
  name = 'ListingsListingType1733400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "listings"
        ADD COLUMN "listing_type" varchar(10) NOT NULL DEFAULT 'RENT',
        ADD CONSTRAINT "CK_listings_listing_type" CHECK ("listing_type" IN ('RENT','SALE'))
    `);
    await queryRunner.query(`
      ALTER TABLE "listings"
        DROP CONSTRAINT "CK_listings_deposit_amount_vnd",
        ALTER COLUMN "deposit_amount_vnd" DROP NOT NULL,
        ADD CONSTRAINT "CK_listings_deposit_by_type" CHECK (
          ("listing_type" = 'RENT' AND "deposit_amount_vnd" IS NOT NULL AND "deposit_amount_vnd" > 0)
          OR ("listing_type" = 'SALE' AND "deposit_amount_vnd" IS NULL))
    `);
    await queryRunner.query(
      `CREATE INDEX "ix_listings_type" ON "listings" ("listing_type", "approval_status", "status") WHERE "deleted_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      DECLARE
        n_images int;
        n_listings int;
      BEGIN
        DELETE FROM "listing_images"
         WHERE "listing_id" IN (SELECT "id" FROM "listings" WHERE "listing_type" = 'SALE');
        GET DIAGNOSTICS n_images = ROW_COUNT;
        DELETE FROM "listings" WHERE "listing_type" = 'SALE';
        GET DIAGNOSTICS n_listings = ROW_COUNT;
        RAISE NOTICE 'ListingsListingType down: đã xóa % tin SALE và % ảnh', n_listings, n_images;
      END $$
    `);
    await queryRunner.query(`DROP INDEX "ix_listings_type"`);
    await queryRunner.query(`
      ALTER TABLE "listings"
        DROP CONSTRAINT "CK_listings_deposit_by_type",
        ALTER COLUMN "deposit_amount_vnd" SET NOT NULL,
        ADD CONSTRAINT "CK_listings_deposit_amount_vnd" CHECK ("deposit_amount_vnd" > 0)
    `);
    await queryRunner.query(`
      ALTER TABLE "listings"
        DROP CONSTRAINT "CK_listings_listing_type",
        DROP COLUMN "listing_type"
    `);
  }
}
