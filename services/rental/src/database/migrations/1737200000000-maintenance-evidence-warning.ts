import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Báo cáo bảo trì kèm ảnh bằng chứng và cảnh cáo chủ trọ (bản demo, 2026-12-03):
 * - `maintenance_reports.evidence_keys`: key S3 của ảnh bằng chứng (server đặt).
 * - `maintenance_requests.warned_at`: lúc quản trị viên cảnh cáo; còn yêu cầu có cột này mà chưa `COMPLETED`
 *   thì chủ trọ bị chặn đăng tin và rút tiền.
 * - Index một phần theo chủ trọ cho câu kiểm "còn bị cảnh cáo không" (đăng tin, rút tiền, giao diện).
 */
export class MaintenanceEvidenceWarning1737200000000 implements MigrationInterface {
  name = 'MaintenanceEvidenceWarning1737200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "maintenance_reports"
        ADD COLUMN IF NOT EXISTS "evidence_keys" text[] NOT NULL DEFAULT '{}'
    `);
    await queryRunner.query(`
      ALTER TABLE "maintenance_requests"
        ADD COLUMN IF NOT EXISTS "warned_at" timestamptz
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "ix_maintenance_requests_warned_open"
        ON "maintenance_requests" ("landlord_id")
        WHERE "warned_at" IS NOT NULL AND "status" <> 'COMPLETED'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "ix_maintenance_requests_warned_open"`);
    await queryRunner.query(`ALTER TABLE "maintenance_requests" DROP COLUMN IF EXISTS "warned_at"`);
    await queryRunner.query(
      `ALTER TABLE "maintenance_reports" DROP COLUMN IF EXISTS "evidence_keys"`,
    );
  }
}
