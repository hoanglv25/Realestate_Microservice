import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Trả phòng (`RE.DEPOSIT_LIFECYCLE` v1.4, 2026-12-04): hai mốc trên đơn, không đổi trạng thái tiền.
 * - `move_out_requested_at`: người thuê gửi yêu cầu trả phòng (route 8); hủy (route 9) thì về `NULL`.
 * - `moved_out_at`: chủ trọ xác nhận (route 10); cùng lúc đặt đích listing `AVAILABLE` (`RENTED → AVAILABLE`).
 * Không thêm index: mọi truy vấn trả phòng đi theo khóa chính `id`.
 */
export class DepositMoveOut1737300000000 implements MigrationInterface {
  name = 'DepositMoveOut1737300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "deposits"
        ADD COLUMN IF NOT EXISTS "move_out_requested_at" timestamptz,
        ADD COLUMN IF NOT EXISTS "moved_out_at" timestamptz
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "deposits"
        DROP COLUMN IF EXISTS "moved_out_at",
        DROP COLUMN IF EXISTS "move_out_requested_at"
    `);
  }
}
