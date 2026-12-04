import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * Bản chụp tên và vai trò người dùng, ghi từ sự kiện `identity.registered` (`RE.CHAT/API_Spec.md §4, §5`).
 * Chỉ để hiển thị tên trong chat; notification không đọc DB của identity.
 */
@Entity('user_snapshots')
export class UserSnapshot {
  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @Column({ name: 'full_name', type: 'varchar', length: 200 })
  fullName!: string;

  @Column({ type: 'varchar', length: 20 })
  role!: string;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
