import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PageQueryDto } from '../../common/response/page-query.dto';
import {
  MAINTENANCE_CATEGORIES,
  MAINTENANCE_STATUSES,
  type MaintenanceCategory,
  type MaintenanceRequest,
  type MaintenanceStatus,
} from '../entities/maintenance-request.entity';
import {
  MAINTENANCE_PENALTIES,
  MAINTENANCE_REPORT_STATUSES,
  type MaintenancePenaltyAction,
  type MaintenanceReport,
  type MaintenanceReportStatus,
} from '../entities/maintenance-report.entity';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateMaintenanceDto {
  @ApiProperty({ format: 'uuid', description: 'ID đơn đặt cọc đã nhận phòng (RELEASED/WITHDRAWN)' })
  @IsUUID('all')
  depositId!: string;

  @ApiProperty({ enum: MAINTENANCE_CATEGORIES, example: 'WATER' })
  @IsIn(MAINTENANCE_CATEGORIES)
  category!: MaintenanceCategory;

  @ApiProperty({
    minLength: 5,
    maxLength: 2000,
    example: 'Vòi nước bồn rửa mặt bị rỉ nước liên tục',
  })
  @Transform(trim)
  @IsString()
  @Length(5, 2000)
  description!: string;
}

export class ConfirmMaintenanceDto {
  @ApiPropertyOptional({
    format: 'date-time',
    description: 'Ngày giờ dự kiến thợ đến sửa (ISO-8601)',
    example: '2026-12-05T09:00:00.000Z',
  })
  @IsOptional()
  @IsDateString()
  scheduledAt?: string;

  @ApiPropertyOptional({ maxLength: 500, example: 'Thợ điện nước sẽ qua lúc 9h sáng mai' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CompleteMaintenanceDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 5, example: 5 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  @ApiPropertyOptional({ maxLength: 500, example: 'Chủ nhà hỗ trợ nhanh, đã sửa xong' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reviewNote?: string;
}

/**
 * Trường chữ của `POST /maintenance/:id/report` (multipart/form-data). Ảnh bằng chứng gửi ở trường tệp
 * `evidence` (1–5 ảnh), kiểm ở `MaintenanceEvidenceService`.
 */
export class ReportMaintenanceDto {
  @ApiProperty({
    minLength: 5,
    maxLength: 1000,
    example: 'Đã quá lịch hẹn nhưng chủ trọ không cho thợ tới sửa và không phản hồi.',
  })
  @Transform(trim)
  @IsString()
  @Length(5, 1000)
  reason!: string;
}

export const RESOLVE_DECISIONS = ['DISMISS', 'WARNING', 'LOCK_ACCOUNT'] as const;
export type ResolveMaintenanceDecision = (typeof RESOLVE_DECISIONS)[number];

export class ResolveMaintenanceReportDto {
  @ApiProperty({ enum: RESOLVE_DECISIONS })
  @IsIn(RESOLVE_DECISIONS)
  decision!: ResolveMaintenanceDecision;

  @ApiProperty({
    minLength: 5,
    maxLength: 1000,
    example: 'Đã kiểm tra: chủ trọ chậm xử lý, cảnh cáo lần 1.',
  })
  @Transform(trim)
  @IsString()
  @Length(5, 1000)
  adminNote!: string;
}

export class ListMaintenanceQuery extends PageQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('all')
  listingId?: string;

  @ApiPropertyOptional({ enum: MAINTENANCE_STATUSES })
  @IsOptional()
  @IsIn(MAINTENANCE_STATUSES)
  status?: MaintenanceStatus;
}

export class ListMaintenanceReportsQuery extends PageQueryDto {
  @ApiPropertyOptional({ enum: MAINTENANCE_REPORT_STATUSES })
  @IsOptional()
  @IsIn(MAINTENANCE_REPORT_STATUSES)
  status?: MaintenanceReportStatus;
}

export class MaintenanceReportSummaryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() reason!: string;
  @ApiProperty({ enum: MAINTENANCE_REPORT_STATUSES }) status!: MaintenanceReportStatus;
  @ApiProperty({ enum: MAINTENANCE_PENALTIES }) penaltyAction!: MaintenancePenaltyAction;
  @ApiPropertyOptional({ type: String, nullable: true }) adminNote!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) handledAt!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty({
    type: [String],
    description: 'URL xem tạm ảnh bằng chứng (presigned GET, có hạn)',
  })
  evidenceUrls!: string[];

  static from(r: MaintenanceReport, evidenceUrls: string[] = []): MaintenanceReportSummaryDto {
    return {
      id: r.id,
      reason: r.reason,
      status: r.status,
      penaltyAction: r.penaltyAction,
      adminNote: r.adminNote,
      handledAt: r.handledAt ? r.handledAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
      evidenceUrls,
    };
  }
}

export class MaintenanceRequestDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) depositId!: string;
  @ApiProperty({ format: 'uuid' }) listingId!: string;
  @ApiProperty() listingTitle!: string;
  @ApiProperty({ format: 'uuid' }) tenantId!: string;
  @ApiProperty({ format: 'uuid' }) landlordId!: string;
  @ApiProperty({ enum: MAINTENANCE_CATEGORIES }) category!: MaintenanceCategory;
  @ApiProperty() description!: string;
  @ApiProperty({ enum: MAINTENANCE_STATUSES }) status!: MaintenanceStatus;
  @ApiPropertyOptional({ type: String, nullable: true }) scheduledAt!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) landlordNote!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) confirmedAt!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) completedAt!: string | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) rating!: number | null;
  @ApiPropertyOptional({ type: String, nullable: true }) reviewNote!: string | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'Lúc quản trị viên cảnh cáo vì yêu cầu này; chưa COMPLETED thì chủ trọ bị chặn đăng tin, rút tiền',
  })
  warnedAt!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiPropertyOptional({ type: MaintenanceReportSummaryDto, nullable: true })
  latestReport!: MaintenanceReportSummaryDto | null;

  static from(
    r: MaintenanceRequest,
    latestReport: MaintenanceReport | null = null,
    evidenceUrls: string[] = [],
  ): MaintenanceRequestDto {
    return {
      id: r.id,
      depositId: r.depositId,
      listingId: r.listingId,
      listingTitle: r.listingTitle,
      tenantId: r.tenantId,
      landlordId: r.landlordId,
      category: r.category,
      description: r.description,
      status: r.status,
      scheduledAt: r.scheduledAt ? r.scheduledAt.toISOString() : null,
      landlordNote: r.landlordNote,
      confirmedAt: r.confirmedAt ? r.confirmedAt.toISOString() : null,
      completedAt: r.completedAt ? r.completedAt.toISOString() : null,
      rating: r.rating,
      reviewNote: r.reviewNote,
      warnedAt: r.warnedAt ? r.warnedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      latestReport: latestReport
        ? MaintenanceReportSummaryDto.from(latestReport, evidenceUrls)
        : null,
    };
  }
}

export class MaintenanceReportAdminDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) requestId!: string;
  @ApiProperty({ format: 'uuid' }) tenantId!: string;
  @ApiProperty({ format: 'uuid' }) landlordId!: string;
  @ApiProperty() reason!: string;
  @ApiProperty({ enum: MAINTENANCE_REPORT_STATUSES }) status!: MaintenanceReportStatus;
  @ApiProperty({ enum: MAINTENANCE_PENALTIES }) penaltyAction!: MaintenancePenaltyAction;
  @ApiPropertyOptional({ type: String, nullable: true }) adminNote!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) handledBy!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) handledAt!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty({
    description: 'Tổng số lần chủ trọ này đã bị xử phạt bảo trì (WARNING/LOCK_ACCOUNT)',
  })
  landlordWarningCount!: number;
  @ApiProperty({ type: MaintenanceRequestDto })
  request!: MaintenanceRequestDto;
}

/** `GET /maintenance/restriction`: chủ trọ có đang bị chặn đăng tin, rút tiền vì bị cảnh cáo bảo trì không */
export class MaintenanceRestrictionDto {
  @ApiProperty() blocked!: boolean;
  @ApiProperty({
    type: [String],
    description: 'Các yêu cầu bị cảnh cáo chưa được người thuê xác nhận đã sửa',
  })
  requestIds!: string[];
}
