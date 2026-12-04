import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const MAINTENANCE_CATEGORIES = ['ELECTRIC', 'WATER', 'FURNITURE', 'OTHER'] as const;
export type MaintenanceCategory = (typeof MAINTENANCE_CATEGORIES)[number];

export const MAINTENANCE_STATUSES = [
  'PENDING_LANDLORD',
  'WAITING_REPAIR',
  'COMPLETED',
  'REPORTED',
  'RESOLVED_BY_ADMIN',
] as const;
export type MaintenanceStatus = (typeof MAINTENANCE_STATUSES)[number];

/** Yêu cầu còn mở (chưa xong): trả phòng bị chặn khi đơn còn yêu cầu ở các trạng thái này (v1.4). */
export const MAINTENANCE_OPEN_STATUSES: readonly MaintenanceStatus[] = [
  'PENDING_LANDLORD',
  'WAITING_REPAIR',
  'REPORTED',
];

/** Yêu cầu báo sự cố / sửa chữa gắn với đơn đặt cọc đã nhận phòng (`RELEASED` / `WITHDRAWN`). */
@Entity('maintenance_requests')
export class MaintenanceRequest {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'deposit_id', type: 'uuid' })
  depositId!: string;

  @Column({ name: 'listing_id', type: 'uuid' })
  listingId!: string;

  @Column({ name: 'listing_title', type: 'text' })
  listingTitle!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'landlord_id', type: 'uuid' })
  landlordId!: string;

  @Column({ type: 'varchar', length: 20 })
  category!: MaintenanceCategory;

  @Column({ type: 'text' })
  description!: string;

  @Column({ type: 'varchar', length: 30, default: 'PENDING_LANDLORD' })
  status!: MaintenanceStatus;

  @Column({ name: 'previous_status', type: 'varchar', length: 30, nullable: true })
  previousStatus!: MaintenanceStatus | null;

  @Column({ name: 'scheduled_at', type: 'timestamptz', nullable: true })
  scheduledAt!: Date | null;

  @Column({ name: 'landlord_note', type: 'varchar', length: 500, nullable: true })
  landlordNote!: string | null;

  @Column({ name: 'confirmed_at', type: 'timestamptz', nullable: true })
  confirmedAt!: Date | null;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt!: Date | null;

  @Column({ type: 'smallint', nullable: true })
  rating!: number | null;

  @Column({ name: 'review_note', type: 'varchar', length: 500, nullable: true })
  reviewNote!: string | null;

  /**
   * Quản trị viên cảnh cáo chủ trọ vì yêu cầu này. Còn ít nhất một yêu cầu `warned_at IS NOT NULL` chưa `COMPLETED`
   * thì chủ trọ không đăng tin mới (listing) và không tạo lệnh rút (`withdrawal-eligibility`).
   */
  @Column({ name: 'warned_at', type: 'timestamptz', nullable: true })
  warnedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
