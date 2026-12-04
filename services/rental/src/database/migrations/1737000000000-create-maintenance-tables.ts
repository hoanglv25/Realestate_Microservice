import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Nghiệp vụ bảo trì / sửa chữa (User ↔ Chủ trọ) và báo cáo xử phạt Chủ trọ (Admin).
 */
export class CreateMaintenanceTables1737000000000 implements MigrationInterface {
  name = 'CreateMaintenanceTables1737000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "maintenance_requests" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "deposit_id" uuid NOT NULL,
        "listing_id" uuid NOT NULL,
        "listing_title" text NOT NULL,
        "tenant_id" uuid NOT NULL,
        "landlord_id" uuid NOT NULL,
        "category" varchar(20) NOT NULL,
        "description" text NOT NULL,
        "status" varchar(30) NOT NULL DEFAULT 'PENDING_LANDLORD',
        "previous_status" varchar(30),
        "scheduled_at" timestamptz,
        "landlord_note" varchar(500),
        "confirmed_at" timestamptz,
        "completed_at" timestamptz,
        "rating" smallint,
        "review_note" varchar(500),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_maintenance_requests" PRIMARY KEY ("id"),
        CONSTRAINT "FK_maintenance_requests_deposit" FOREIGN KEY ("deposit_id") REFERENCES "deposits"("id") ON DELETE RESTRICT,
        CONSTRAINT "CK_maintenance_requests_category" CHECK ("category" IN ('ELECTRIC','WATER','FURNITURE','OTHER')),
        CONSTRAINT "CK_maintenance_requests_status" CHECK ("status" IN ('PENDING_LANDLORD','WAITING_REPAIR','COMPLETED','REPORTED','RESOLVED_BY_ADMIN')),
        CONSTRAINT "CK_maintenance_requests_rating" CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 5))
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_maintenance_requests_tenant_created" ON "maintenance_requests" ("tenant_id", "created_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_maintenance_requests_landlord_created" ON "maintenance_requests" ("landlord_id", "created_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_maintenance_requests_deposit" ON "maintenance_requests" ("deposit_id")
    `);

    await queryRunner.query(`
      CREATE TABLE "maintenance_reports" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "request_id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "landlord_id" uuid NOT NULL,
        "reason" text NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'OPEN',
        "penalty_action" varchar(30) NOT NULL DEFAULT 'NONE',
        "admin_note" varchar(1000),
        "handled_by" uuid,
        "handled_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_maintenance_reports" PRIMARY KEY ("id"),
        CONSTRAINT "FK_maintenance_reports_request" FOREIGN KEY ("request_id") REFERENCES "maintenance_requests"("id") ON DELETE CASCADE,
        CONSTRAINT "CK_maintenance_reports_status" CHECK ("status" IN ('OPEN','RESOLVED','DISMISSED')),
        CONSTRAINT "CK_maintenance_reports_penalty" CHECK ("penalty_action" IN ('NONE','WARNING','LOCK_ACCOUNT'))
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_maintenance_reports_open_request"
        ON "maintenance_reports" ("request_id")
        WHERE "status" = 'OPEN'
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_maintenance_reports_landlord_status" ON "maintenance_reports" ("landlord_id", "status")
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_maintenance_reports_status_created" ON "maintenance_reports" ("status", "created_at" DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "maintenance_reports"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "maintenance_requests"`);
  }
}
