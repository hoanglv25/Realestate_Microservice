import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../../common/auth/authenticated-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { createUuidParamPipe } from '../../common/errors/uuid-param.pipe';
import { ApiEnvelope } from '../../common/response/api-envelope.decorator';
import type { Paginated } from '../../common/response/response-meta';
import {
  CompleteMaintenanceDto,
  ConfirmMaintenanceDto,
  CreateMaintenanceDto,
  ListMaintenanceQuery,
  MaintenanceRequestDto,
  MaintenanceRestrictionDto,
  ReportMaintenanceDto,
} from '../dto/maintenance.dto';
import { EvidenceUploadErrorsInterceptor } from '../http/evidence-upload-errors.interceptor';
import type { EvidenceFile } from '../services/maintenance-evidence.service';
import { MAX_EVIDENCE_FILES } from '../services/maintenance-evidence.service';
import { MaintenanceService } from '../services/maintenance.service';

const idPipe = createUuidParamPipe('id');

/** Yêu cầu bảo trì / sửa chữa của người thuê & chủ trọ: /api/v1/maintenance */
@ApiTags('maintenance')
@ApiBearerAuth()
@Controller('maintenance')
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Post()
  @Roles('TENANT')
  @ApiOperation({
    summary: 'Người thuê gửi yêu cầu báo sự cố / sửa chữa (trạng thái Đợi chủ trọ xác nhận)',
  })
  @ApiEnvelope(MaintenanceRequestDto, { status: 201 })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'RENTAL_MAINTENANCE_DEPOSIT_NOT_RENTED',
  })
  create(
    @CurrentUser('sub') tenantId: string,
    @Body() dto: CreateMaintenanceDto,
  ): Promise<MaintenanceRequestDto> {
    return this.maintenance.create(tenantId, dto);
  }

  @Get('mine')
  @Roles('TENANT', 'LANDLORD')
  @ApiOperation({ summary: 'Danh sách yêu cầu bảo trì của tôi (Người thuê hoặc Chủ trọ)' })
  @ApiEnvelope(MaintenanceRequestDto, { isArray: true })
  findMine(
    @CurrentUser() user: AuthUser,
    @Query() query: ListMaintenanceQuery,
  ): Promise<Paginated<MaintenanceRequestDto>> {
    return this.maintenance.findMine(user, query);
  }

  @Get('restriction')
  @Roles('LANDLORD')
  @ApiOperation({
    summary:
      'Chủ trọ có đang bị chặn đăng tin / rút tiền do còn yêu cầu bảo trì bị cảnh cáo chưa xong không',
  })
  @ApiEnvelope(MaintenanceRestrictionDto)
  restriction(@CurrentUser('sub') landlordId: string): Promise<MaintenanceRestrictionDto> {
    return this.maintenance.restrictionOf(landlordId);
  }

  @Post(':id/confirm')
  @HttpCode(200)
  @Roles('LANDLORD')
  @ApiOperation({ summary: 'Chủ trọ xác nhận tiếp nhận & hẹn lịch thợ → Đợi sửa chữa' })
  @ApiEnvelope(MaintenanceRequestDto)
  @ApiForbiddenResponse({ type: ErrorResponseDto })
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'RENTAL_INVALID_TRANSITION' })
  confirm(
    @CurrentUser('sub') landlordId: string,
    @Param('id', idPipe) id: string,
    @Body() dto: ConfirmMaintenanceDto,
  ): Promise<MaintenanceRequestDto> {
    return this.maintenance.confirm(landlordId, id, dto);
  }

  @Post(':id/complete')
  @HttpCode(200)
  @Roles('TENANT')
  @ApiOperation({
    summary: 'Người thuê xác nhận đã được sửa (+ đánh giá sao tùy chọn) → Đã được sửa',
  })
  @ApiEnvelope(MaintenanceRequestDto)
  @ApiForbiddenResponse({ type: ErrorResponseDto })
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'RENTAL_INVALID_TRANSITION' })
  complete(
    @CurrentUser('sub') tenantId: string,
    @Param('id', idPipe) id: string,
    @Body() dto: CompleteMaintenanceDto,
  ): Promise<MaintenanceRequestDto> {
    return this.maintenance.complete(tenantId, id, dto);
  }

  @Post(':id/report')
  @HttpCode(200)
  @Roles('TENANT')
  @UseInterceptors(
    EvidenceUploadErrorsInterceptor,
    FilesInterceptor('evidence', MAX_EVIDENCE_FILES),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['reason', 'evidence'],
      properties: {
        reason: { type: 'string', minLength: 5, maxLength: 1000 },
        evidence: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_EVIDENCE_FILES,
          items: { type: 'string', format: 'binary' },
          description: 'Ảnh bằng chứng jpg/png/webp',
        },
      },
    },
  })
  @ApiOperation({ summary: 'Người thuê báo cáo chủ trọ lên quản trị viên, kèm 1–5 ảnh bằng chứng' })
  @ApiEnvelope(MaintenanceRequestDto)
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'RENTAL_MAINTENANCE_EVIDENCE_INVALID',
  })
  @ApiForbiddenResponse({ type: ErrorResponseDto })
  @ApiConflictResponse({ type: ErrorResponseDto })
  report(
    @CurrentUser('sub') tenantId: string,
    @Param('id', idPipe) id: string,
    @Body() dto: ReportMaintenanceDto,
    @UploadedFiles() files: EvidenceFile[] | undefined,
  ): Promise<MaintenanceRequestDto> {
    return this.maintenance.report(tenantId, id, dto, files ?? []);
  }
}
