import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { createUuidParamPipe } from '../../common/errors/uuid-param.pipe';
import { ApiEnvelope } from '../../common/response/api-envelope.decorator';
import type { Paginated } from '../../common/response/response-meta';
import {
  ListMaintenanceReportsQuery,
  MaintenanceReportAdminDto,
  ResolveMaintenanceReportDto,
} from '../dto/maintenance.dto';
import { MaintenanceService } from '../services/maintenance.service';

const idPipe = createUuidParamPipe('id');

/** Quản trị viên xử lý báo cáo vi phạm bảo trì: /api/v1/admin/maintenance */
@ApiTags('admin-maintenance')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('admin/maintenance')
export class MaintenanceAdminController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Get('reports')
  @ApiOperation({ summary: 'Danh sách báo cáo vi phạm bảo trì từ người thuê' })
  @ApiEnvelope(MaintenanceReportAdminDto, { isArray: true })
  listReports(
    @Query() query: ListMaintenanceReportsQuery,
  ): Promise<Paginated<MaintenanceReportAdminDto>> {
    return this.maintenance.listReportsAdmin(query);
  }

  @Post('reports/:id/resolve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Xử lý báo cáo bảo trì (DISMISS / WARNING / LOCK_ACCOUNT)' })
  @ApiEnvelope(MaintenanceReportAdminDto)
  resolveReport(
    @CurrentUser('sub') adminId: string,
    @Param('id', idPipe) id: string,
    @Body() dto: ResolveMaintenanceReportDto,
  ): Promise<MaintenanceReportAdminDto> {
    return this.maintenance.resolveReportAdmin(adminId, id, dto);
  }
}
