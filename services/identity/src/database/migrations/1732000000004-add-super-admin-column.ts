import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phân cấp quản trị viên: thêm cột `is_super_admin` cho bảng `users`.
 * - Admin gốc (tạo bằng seed, `created_by IS NULL`) tự động được đặt `is_super_admin = true` và luôn được bảo vệ.
 * - Admin do quản trị viên khác tạo có `is_super_admin = false` mặc định; chỉ được quản lý nhân viên khi được cấp `is_super_admin = true`.
 */
export class AddSuperAdminColumn1732000000004 implements MigrationInterface {
  name = 'AddSuperAdminColumn1732000000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        ADD COLUMN "is_super_admin" boolean NOT NULL DEFAULT false
    `);
    await queryRunner.query(`
      UPDATE "users"
         SET "is_super_admin" = true
       WHERE "role" = 'ADMIN' AND "created_by" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        DROP COLUMN "is_super_admin"
    `);
  }
}
