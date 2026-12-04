import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, Length, MaxLength, ValidateIf } from 'class-validator';
import { PageQueryDto } from '../../common/response/page-query.dto';
import { VIEWING_STATUSES } from '../entities/viewing.entity';
import type { Viewing, ViewingCancelReason, ViewingStatus } from '../entities/viewing.entity';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export const VIEWING_RESPOND_DECISIONS = ['ACCEPT', 'DECLINE', 'APPROVE_CANCEL'] as const;
export type ViewingRespondDecision = (typeof VIEWING_RESPOND_DECISIONS)[number];

/** Body `POST /viewings` (route 1). Không có giờ hẹn: hai bên thống nhất qua chat. */
export class CreateViewingDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID(undefined, { message: 'listingId phải là UUID' })
  listingId!: string;

  @ApiPropertyOptional({ maxLength: 500, example: 'Tôi muốn xem vào cuối tuần' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

/**
 * Body `POST /viewings/:id/respond`:
 * - `ACCEPT`: chủ trọ xác nhận lịch hẹn (REQUESTED → CONFIRMED).
 * - `DECLINE`: chủ trọ từ chối (REQUESTED → DECLINED), bắt buộc kèm lý do `note`.
 * - `APPROVE_CANCEL`: chủ trọ xác nhận hủy lịch theo yêu cầu của khách (CANCEL_REQUESTED → CANCELLED).
 */
export class RespondViewingDto {
  @ApiProperty({ enum: VIEWING_RESPOND_DECISIONS })
  @IsIn(VIEWING_RESPOND_DECISIONS)
  decision!: ViewingRespondDecision;

  @ApiPropertyOptional({ maxLength: 500, description: 'Bắt buộc khi từ chối (tối thiểu 3 ký tự)' })
  @ValidateIf((o: RespondViewingDto) => o.decision === 'DECLINE')
  @Transform(trim)
  @IsString({ message: 'Vui lòng nhập lý do từ chối' })
  @Length(3, 500, { message: 'Lý do từ chối cần từ 3 đến 500 ký tự' })
  @ValidateIf((o: RespondViewingDto) => o.decision !== 'DECLINE')
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** Query `GET /viewings/mine`. */
export class ListViewingsQuery extends PageQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID(undefined, { message: 'listingId phải là UUID' })
  listingId?: string;

  @ApiPropertyOptional({ enum: VIEWING_STATUSES })
  @IsOptional()
  @IsIn(VIEWING_STATUSES)
  status?: ViewingStatus;
}

/** Lịch xem trả ra ngoài. */
export class ViewingDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) listingId!: string;
  @ApiProperty() listingTitle!: string;
  @ApiProperty({ format: 'uuid' }) tenantId!: string;
  @ApiProperty({ format: 'uuid' }) ownerId!: string;
  @ApiProperty({ enum: VIEWING_STATUSES }) status!: ViewingStatus;
  @ApiProperty({ enum: ['TENANT', 'LISTING_DEPOSITED'], nullable: true })
  cancelReason!: ViewingCancelReason | null;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({ type: String, nullable: true }) responseNote!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) confirmedAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) cancelRequestedAt!:
    string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;

  static from(v: Viewing): ViewingDto {
    return {
      id: v.id,
      listingId: v.listingId,
      listingTitle: v.listingTitle,
      tenantId: v.tenantId,
      ownerId: v.ownerId,
      status: v.status,
      cancelReason: v.cancelReason,
      note: v.note,
      responseNote: v.responseNote,
      confirmedAt: v.confirmedAt ? v.confirmedAt.toISOString() : null,
      cancelRequestedAt: v.cancelRequestedAt ? v.cancelRequestedAt.toISOString() : null,
      createdAt: v.createdAt.toISOString(),
    };
  }
}
