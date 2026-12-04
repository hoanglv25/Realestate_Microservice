import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Mở rộng vòng đời lịch hẹn xem nhà:
 * - Thêm trạng thái `CANCEL_REQUESTED` (người thuê yêu cầu hủy lịch đã được chủ trọ xác nhận, chờ chủ trọ xác nhận hủy).
 * - Thêm cột `response_note` (lý do từ chối hoặc ghi chú phản hồi của chủ trọ) và `cancel_requested_at`.
 * - Mở rộng chỉ mục duy nhất `ux_viewings_open_per_tenant` cho mọi trạng thái đang hoạt động (REQUESTED, CONFIRMED, CANCEL_REQUESTED).
 */
export class ViewingConfirmAndCancelFlow1737100000000 implements MigrationInterface {
  name = 'ViewingConfirmAndCancelFlow1737100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "viewings"
        DROP CONSTRAINT IF EXISTS "ck_viewings_status"
    `);
    await queryRunner.query(`
      ALTER TABLE "viewings"
        ADD CONSTRAINT "ck_viewings_status"
        CHECK ("status" IN ('REQUESTED','CONFIRMED','DECLINED','CANCEL_REQUESTED','CANCELLED'))
    `);
    await queryRunner.query(`
      ALTER TABLE "viewings"
        ADD COLUMN IF NOT EXISTS "response_note" varchar(500),
        ADD COLUMN IF NOT EXISTS "cancel_requested_at" timestamptz
    `);
    await queryRunner.query(`DROP INDEX IF EXISTS "ux_viewings_open_per_tenant"`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "ux_viewings_open_per_tenant"
        ON "viewings" ("listing_id", "tenant_id")
        WHERE "status" IN ('REQUESTED','CONFIRMED','CANCEL_REQUESTED')
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "ux_viewings_open_per_tenant"`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "ux_viewings_open_per_tenant"
        ON "viewings" ("listing_id", "tenant_id")
        WHERE "status" = 'REQUESTED'
    `);
    await queryRunner.query(`
      ALTER TABLE "viewings"
        DROP COLUMN IF EXISTS "cancel_requested_at",
        DROP COLUMN IF EXISTS "response_note"
    `);
    await queryRunner.query(`
      ALTER TABLE "viewings"
        DROP CONSTRAINT IF EXISTS "ck_viewings_status"
    `);
    await queryRunner.query(`
      ALTER TABLE "viewings"
        ADD CONSTRAINT "ck_viewings_status"
        CHECK ("status" IN ('REQUESTED','DECLINED','CONFIRMED','CANCELLED'))
    `);
  }
}
