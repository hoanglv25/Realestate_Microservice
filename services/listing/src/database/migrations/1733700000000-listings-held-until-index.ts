import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Partial index cho `HoldReleaseJob` (`RE.LISTING/API_Spec.md §2.3, §6, §6.5`, v2.3, C28): mỗi phút job quét tin
 * `HELD` quá `held_until` + khoảng đệm (`non-functional-standards.md §1`: truy vấn lặp phải có index). Chỉ chứa tin
 * đang `HELD`, chưa xóa nên rất nhỏ. Không đổi dữ liệu. `down` bỏ index.
 */
export class ListingsHeldUntilIndex1733700000000 implements MigrationInterface {
  name = 'ListingsHeldUntilIndex1733700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "ix_listings_held_until" ON "listings" ("held_until") WHERE "status" = 'HELD' AND "deleted_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "ix_listings_held_until"`);
  }
}
