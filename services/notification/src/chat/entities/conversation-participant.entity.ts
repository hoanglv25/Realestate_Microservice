import { Entity, PrimaryColumn } from 'typeorm';

/** Người tham gia hội thoại (`RE.CHAT/API_Spec.md §4`). Khóa chính (hội thoại, người dùng). */
@Entity('conversation_participants')
export class ConversationParticipant {
  @PrimaryColumn({ name: 'conversation_id', type: 'uuid' })
  conversationId!: string;

  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId!: string;
}
