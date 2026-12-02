import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bỏ bước chủ trọ xác nhận đơn (B2 chốt lại 2026-12-02; `RE.DEPOSIT_LIFECYCLE` v2.0, `RE.DEPOSIT_SAGA` v2.0 §6).
 *
 * Cột `seller_acknowledged_at` (Báo cáo Bảng 3.5) chỉ phục vụ route `POST /deposits/:id/acknowledge` đã xóa; không index,
 * ràng buộc, view nào phụ thuộc. `down` thêm lại cột `NULL` (mốc cũ không khôi phục được).
 */
export class DropSellerAcknowledgedAt1766000000000 implements MigrationInterface {
  name = 'DropSellerAcknowledgedAt1766000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "deposits" DROP COLUMN "seller_acknowledged_at"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "deposits" ADD COLUMN "seller_acknowledged_at" timestamptz NULL`,
    );
  }
}
