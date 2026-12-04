import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const VIEWING_STATUSES = [
  'REQUESTED',
  'CONFIRMED',
  'DECLINED',
  'CANCEL_REQUESTED',
  'CANCELLED',
] as const;
export type ViewingStatus = (typeof VIEWING_STATUSES)[number];
export type ViewingCancelReason = 'TENANT' | 'LISTING_DEPOSITED';

/**
 * Yêu cầu xem nhà (`viewings`):
 * - `REQUESTED`: đợi chủ trọ xác nhận.
 * - `CONFIRMED`: chủ trọ đã xác nhận → user thấy "Đã đặt lịch hẹn".
 * - `DECLINED`: chủ trọ từ chối kèm lý do (`responseNote`).
 * - `CANCEL_REQUESTED`: user bấm hủy sau khi chủ trọ đã xác nhận → đợi chủ trọ xác nhận hủy.
 * - `CANCELLED`: đã hủy (hủy ngay khi đang REQUESTED, hoặc chủ trọ xác nhận hủy, hoặc căn đã có người cọc).
 */
@Entity('viewings')
export class Viewing {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'listing_id', type: 'uuid' })
  listingId!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId!: string;

  @Column({ name: 'listing_title', type: 'varchar', length: 200 })
  listingTitle!: string;

  @Column({ type: 'varchar', length: 20, default: 'REQUESTED' })
  status!: ViewingStatus;

  @Column({ name: 'cancel_reason', type: 'varchar', length: 30, nullable: true })
  cancelReason!: ViewingCancelReason | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note!: string | null;

  @Column({ name: 'response_note', type: 'varchar', length: 500, nullable: true })
  responseNote!: string | null;

  @Column({ name: 'declined_at', type: 'timestamptz', nullable: true })
  declinedAt!: Date | null;

  @Column({ name: 'confirmed_at', type: 'timestamptz', nullable: true })
  confirmedAt!: Date | null;

  @Column({ name: 'cancel_requested_at', type: 'timestamptz', nullable: true })
  cancelRequestedAt!: Date | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
