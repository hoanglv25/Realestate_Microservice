import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Đã xem (`RE.CHAT` v1.3, T4.4b): mỗi người tham gia đọc tới thời điểm nào. `NULL` = chưa đọc tin nào.
 * Không index riêng: luôn đọc theo khóa chính (conversation_id, user_id).
 */
export class ChatLastRead1739000000000 implements MigrationInterface {
  name = 'ChatLastRead1739000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "conversation_participants" ADD COLUMN "last_read_at" timestamptz`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "conversation_participants" DROP COLUMN "last_read_at"`);
  }
}
