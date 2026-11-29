import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tiền cọc tự tính 10% giá thuê (`RE.LISTING/API_Spec.md §6, §6.4`, v2.2, BR-04, C33).
 * Một transaction (mặc định của TypeORM): lỗi ở bước nào thì không bước nào được ghi.
 *
 * 1. Có tin `RENT` (kể cả đã xóa mềm) giá < 500 000 → `throw`, không tự sửa giá (C33): A sửa rồi chạy lại.
 * 2. Tính lại cọc mọi tin `RENT`: `ROUND(price_vnd / 10000.0) * 1000` — `ROUND(numeric)` làm tròn `.5`
 *    ra xa 0, trùng `depositOf` (`listing-deposit.rules.ts`) với số dương. Không đổi `updated_at`, `version`:
 *    sửa dữ liệu theo luật mới, không phải chủ trọ sửa tin. `RAISE NOTICE` số tin đã tính lại. Đơn cọc đã
 *    tạo ở rental giữ bản chụp cũ.
 * 3. CHECK `CK_listings_rent_min_price` (cùng giá trị `MIN_RENT_PRICE_VND`).
 *
 * `down` chỉ bỏ CHECK; tiền cọc cũ không khôi phục (không lưu lại), chỉ dữ liệu dev.
 */
export class ListingsDepositTenPercent1733600000000 implements MigrationInterface {
  name = 'ListingsDepositTenPercent1733600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const low: Array<{ n: number; ids: string[] }> = await queryRunner.query(`
      SELECT count(*)::int AS n, (array_agg(id ORDER BY id))[1:10]::text[] AS ids
        FROM "listings"
       WHERE "listing_type" = 'RENT' AND "price_vnd" < 500000
    `);
    if (low[0].n > 0) {
      throw new Error(
        `Có ${low[0].n} tin RENT có giá dưới 500000 VND (kể cả tin đã xóa mềm), ví dụ: ` +
          `${low[0].ids.join(', ')}. Sửa giá các tin này rồi chạy lại migration (C33: không tự sửa giá).`,
      );
    }
    // Một khối DO: cập nhật rồi RAISE NOTICE số tin đã tính lại (hiện trong log migration)
    await queryRunner.query(`
      DO $$
      DECLARE n_listings int;
      BEGIN
        UPDATE "listings"
           SET "deposit_amount_vnd" = ROUND("price_vnd" / 10000.0) * 1000
         WHERE "listing_type" = 'RENT';
        GET DIAGNOSTICS n_listings = ROW_COUNT;
        RAISE NOTICE 'ListingsDepositTenPercent: đã tính lại tiền cọc của % tin RENT', n_listings;
      END $$
    `);
    await queryRunner.query(`
      ALTER TABLE "listings"
        ADD CONSTRAINT "CK_listings_rent_min_price" CHECK ("listing_type" <> 'RENT' OR "price_vnd" >= 500000)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "listings" DROP CONSTRAINT "CK_listings_rent_min_price"`);
  }
}
