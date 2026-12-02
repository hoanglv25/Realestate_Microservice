import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Chủ trọ xác nhận đã nhận tiền sau khi quản trị viên chuyển khoản kèm chứng từ.
 * [cần xác nhận] chưa có trong RE.PAYOUT — thêm theo yêu cầu FE (B), chờ A/C duyệt.
 */
export class AddWithdrawalOwnerConfirmed1765000000000 implements MigrationInterface {
  name = 'AddWithdrawalOwnerConfirmed1765000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "withdrawal_requests" ADD COLUMN "owner_confirmed_at" timestamptz NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "withdrawal_requests" DROP COLUMN "owner_confirmed_at"`);
  }
}
