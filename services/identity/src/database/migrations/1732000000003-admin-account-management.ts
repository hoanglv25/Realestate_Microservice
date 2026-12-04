import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * T2.12 (C49): quản trị viên tạo, sửa, xóa mềm tài khoản quản trị viên. Theo `RE.IDENTITY/API_Spec.md §6`
 * (v2.9): trạng thái `DELETED`, người tạo (`created_by`), mốc và người xóa (`deleted_at`, `deleted_by`).
 *
 * `down` không xóa được trạng thái đang dùng: dòng `DELETED` được đưa về `LOCKED` (vẫn chặn đăng nhập), ghi
 * mốc, người xóa vào `locked_*` để không mất dấu vết, rồi mới khôi phục CHECK cũ.
 */
export class AdminAccountManagement1732000000003 implements MigrationInterface {
  name = 'AdminAccountManagement1732000000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "CK_users_status"`);
    await queryRunner.query(`
      ALTER TABLE "users" ADD CONSTRAINT "CK_users_status"
        CHECK ("status" IN ('PENDING_VERIFICATION','ACTIVE','LOCKED','DELETED'))
    `);
    await queryRunner.query(`
      ALTER TABLE "users"
        ADD COLUMN "created_by" uuid,
        ADD COLUMN "deleted_at" timestamptz,
        ADD COLUMN "deleted_by" uuid
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "users"
         SET "status" = 'LOCKED', "locked_at" = "deleted_at", "locked_by" = "deleted_by",
             "lock_reason" = 'Đã xóa (rollback v2.9)'
       WHERE "status" = 'DELETED'
    `);
    await queryRunner.query(`
      ALTER TABLE "users"
        DROP COLUMN "deleted_by",
        DROP COLUMN "deleted_at",
        DROP COLUMN "created_by"
    `);
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "CK_users_status"`);
    await queryRunner.query(`
      ALTER TABLE "users" ADD CONSTRAINT "CK_users_status"
        CHECK ("status" IN ('PENDING_VERIFICATION','ACTIVE','LOCKED'))
    `);
  }
}
