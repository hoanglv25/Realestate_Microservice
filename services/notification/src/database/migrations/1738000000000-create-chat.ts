import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bảng chat (T4.4b) của notification, đúng DDL ở `RE.CHAT/API_Spec.md §4`: hội thoại, người tham gia, tin nhắn,
 * bản chụp người dùng (tên hiển thị, ghi từ sự kiện `identity.registered`).
 *
 * `user_id`, `sender_id`, `listing_id` tham chiếu service khác: không khóa ngoại (ADR-0005). Mốc lớn hơn
 * `1737000000000` (bảng `notifications`, T4.2) để chạy sau (T4.4b).
 */
export class CreateChat1738000000000 implements MigrationInterface {
  name = 'CreateChat1738000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "conversations" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "type" varchar(20) NOT NULL
          CONSTRAINT "ck_conversations_type" CHECK ("type" IN ('TENANT_LANDLORD','SUPPORT')),
        "listing_id" uuid,
        "last_message_at" timestamptz,
        "last_message_preview" varchar(200),
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "conversation_participants" (
        "conversation_id" uuid NOT NULL REFERENCES "conversations"("id"),
        "user_id" uuid NOT NULL,
        PRIMARY KEY ("conversation_id", "user_id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "ix_participants_user" ON "conversation_participants" ("user_id")`,
    );
    await queryRunner.query(`
      CREATE TABLE "messages" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "conversation_id" uuid NOT NULL REFERENCES "conversations"("id"),
        "sender_id" uuid NOT NULL,
        "text" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "ix_messages_conversation" ON "messages" ("conversation_id", "created_at" DESC)`,
    );
    await queryRunner.query(`
      CREATE TABLE "user_snapshots" (
        "user_id" uuid PRIMARY KEY,
        "full_name" varchar(200) NOT NULL,
        "role" varchar(20) NOT NULL,
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "user_snapshots"`);
    await queryRunner.query(`DROP TABLE "messages"`);
    await queryRunner.query(`DROP TABLE "conversation_participants"`);
    await queryRunner.query(`DROP TABLE "conversations"`);
  }
}
