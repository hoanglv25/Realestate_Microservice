import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { NotificationType } from '../events/message-templates';

/**
 * Thông báo trong ứng dụng (`RE.NOTIFICATION/API_Spec.md §6`). Gửi một người (`user_id`) hoặc theo vai trò
 * (`recipient_role = 'ADMIN'`, `user_id` null: mọi quản trị viên cùng thấy, một người đọc là đã đọc).
 * `data` là `jsonb` (ADR-0008); `source_event_id` là lớp chống trùng thứ hai ngoài `processed_events`.
 */
@Entity('notifications')
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId!: string | null;

  @Column({ name: 'recipient_role', type: 'varchar', length: 20, nullable: true })
  recipientRole!: 'ADMIN' | null;

  @Column({ type: 'varchar', length: 40 })
  type!: NotificationType;

  @Column({ type: 'varchar', length: 200 })
  title!: string;

  @Column({ type: 'text' })
  body!: string;

  @Column({ type: 'jsonb', default: () => `'{}'` })
  data!: Record<string, string>;

  @Column({ name: 'source_event_id', type: 'uuid' })
  sourceEventId!: string;

  @Column({ name: 'read_at', type: 'timestamptz', nullable: true })
  readAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
