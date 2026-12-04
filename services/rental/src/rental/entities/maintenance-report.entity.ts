import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export const MAINTENANCE_REPORT_STATUSES = ['OPEN', 'RESOLVED', 'DISMISSED'] as const;
export type MaintenanceReportStatus = (typeof MAINTENANCE_REPORT_STATUSES)[number];

export const MAINTENANCE_PENALTIES = ['NONE', 'WARNING', 'LOCK_ACCOUNT'] as const;
export type MaintenancePenaltyAction = (typeof MAINTENANCE_PENALTIES)[number];

/** Báo cáo vi phạm của người thuê gửi lên Admin khi chủ trọ không xác nhận hoặc không sửa chữa. */
@Entity('maintenance_reports')
export class MaintenanceReport {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'request_id', type: 'uuid' })
  requestId!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'landlord_id', type: 'uuid' })
  landlordId!: string;

  @Column({ type: 'text' })
  reason!: string;

  @Column({ type: 'varchar', length: 20, default: 'OPEN' })
  status!: MaintenanceReportStatus;

  @Column({ name: 'penalty_action', type: 'varchar', length: 30, default: 'NONE' })
  penaltyAction!: MaintenancePenaltyAction;

  @Column({ name: 'admin_note', type: 'varchar', length: 1000, nullable: true })
  adminNote!: string | null;

  @Column({ name: 'handled_by', type: 'uuid', nullable: true })
  handledBy!: string | null;

  @Column({ name: 'handled_at', type: 'timestamptz', nullable: true })
  handledAt!: Date | null;

  /** Key ảnh bằng chứng trên S3 (bucket `payment-proofs`, tiền tố `maintenance-evidence/`), server tự đặt. */
  @Column({ name: 'evidence_keys', type: 'text', array: true, default: () => "'{}'" })
  evidenceKeys!: string[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
