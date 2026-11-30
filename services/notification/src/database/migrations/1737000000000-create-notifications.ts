import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bảng `notifications`, đúng DDL ở `RE.NOTIFICATION/API_Spec.md §6`. `user_id` không khóa ngoại (người dùng thuộc
 * identity, ADR-0005). Chống trùng lớp hai: `UNIQUE (source_event_id, user_id)` cho thông báo cá nhân, index một phần
 * `uq_notifications_role_event` cho thông báo theo vai trò (`user_id` null không bị UNIQUE thường chặn).
 * Chat (T4.4b) tạo bảng của mình ở migration riêng, mốc thời gian lớn hơn.
 */
export class CreateNotifications1737000000000 implements MigrationInterface {
  name = 'CreateNotifications1737000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "notifications" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid,
        "recipient_role" varchar(20) CONSTRAINT "ck_notifications_recipient_role" CHECK ("recipient_role" IN ('ADMIN')),
        "type" varchar(40) NOT NULL,
        "title" varchar(200) NOT NULL,
        "body" text NOT NULL,
        "data" jsonb NOT NULL DEFAULT '{}',
        "source_event_id" uuid NOT NULL,
        "read_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_notifications_event_user" UNIQUE ("source_event_id", "user_id"),
        CONSTRAINT "ck_notifications_recipient" CHECK ("user_id" IS NOT NULL OR "recipient_role" IS NOT NULL)
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_notifications_role_event" ON "notifications" ("source_event_id", "recipient_role") WHERE "recipient_role" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_notifications_role" ON "notifications" ("recipient_role", "created_at" DESC) WHERE "recipient_role" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_notifications_user" ON "notifications" ("user_id", "created_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_notifications_unread" ON "notifications" ("user_id") WHERE "read_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "notifications"`);
  }
}
