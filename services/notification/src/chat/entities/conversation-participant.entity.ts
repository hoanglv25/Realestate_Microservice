import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Người tham gia hội thoại (`RE.CHAT/API_Spec.md §4`). Khóa chính (hội thoại, người dùng). */
@Entity('conversation_participants')
export class ConversationParticipant {
  @PrimaryColumn({ name: 'conversation_id', type: 'uuid' })
  conversationId!: string;

  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId!: string;

  /** Đọc tới thời điểm này (đã xem, v1.3); `null` = chưa đọc. */
  @Column({ name: 'last_read_at', type: 'timestamptz', nullable: true })
  lastReadAt!: Date | null;
}
