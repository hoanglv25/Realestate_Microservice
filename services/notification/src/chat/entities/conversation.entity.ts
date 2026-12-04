import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export const CONVERSATION_TYPES = ['TENANT_LANDLORD', 'SUPPORT'] as const;
export type ConversationType = (typeof CONVERSATION_TYPES)[number];

/** Hội thoại (`RE.CHAT/API_Spec.md §4`). `TENANT_LANDLORD` gắn với một tin (`listing_id`, có thể trống). */
@Entity('conversations')
export class Conversation {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 20 })
  type!: ConversationType;

  @Column({ name: 'listing_id', type: 'uuid', nullable: true })
  listingId!: string | null;

  @Column({ name: 'last_message_at', type: 'timestamptz', nullable: true })
  lastMessageAt!: Date | null;

  @Column({ name: 'last_message_preview', type: 'varchar', length: 200, nullable: true })
  lastMessagePreview!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
