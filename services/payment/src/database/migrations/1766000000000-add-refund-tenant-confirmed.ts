import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Người thuê xác nhận đã nhận tiền hoàn sau khi quản trị viên chuyển khoản kèm chứng từ.
 * [cần xác nhận] chưa có trong RE.PAYOUT — thêm theo yêu cầu FE (B), cùng luồng với `owner_confirmed_at`.
 */
export class AddRefundTenantConfirmed1766000000000 implements MigrationInterface {
  name = 'AddRefundTenantConfirmed1766000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "refund_requests" ADD COLUMN "tenant_confirmed_at" timestamptz NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "refund_requests" DROP COLUMN "tenant_confirmed_at"`);
  }
}
