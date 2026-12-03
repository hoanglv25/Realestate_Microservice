import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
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
  CreateViewingDto,
  ListViewingsQuery,
  RespondViewingDto,
  ViewingDto,
} from '../dto/viewing.dto';
import { ViewingService } from '../services/viewing.service';

const idPipe = createUuidParamPipe('id');

/** Lịch hẹn xem nhà: /api/v1/viewings. */
@ApiTags('viewings')
@ApiBearerAuth()
@Controller('viewings')
export class ViewingsController {
  constructor(private readonly viewings: ViewingService) {}

  @Post()
  @Roles('TENANT')
  @ApiOperation({ summary: 'Đặt lịch hẹn xem nhà (trạng thái Đợi chủ trọ xác nhận)' })
  @ApiEnvelope(ViewingDto, { status: 201 })
  @ApiNotFoundResponse({ type: ErrorResponseDto, description: 'LISTING_NOT_FOUND' })
  @ApiForbiddenResponse({ type: ErrorResponseDto, description: 'RENTAL_VIEWING_OWN_LISTING' })
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'RENTAL_VIEWING_DUPLICATE' })
  request(
    @CurrentUser('sub') tenantId: string,
    @Body() dto: CreateViewingDto,
  ): Promise<ViewingDto> {
    return this.viewings.request(tenantId, dto);
  }

  @Get('mine')
  @Roles('TENANT', 'LANDLORD')
  @ApiOperation({ summary: 'Lịch hẹn của tôi (người thuê: tôi gửi; chủ trọ: trên tin của tôi)' })
  @ApiEnvelope(ViewingDto, { isArray: true })
  findMine(
    @CurrentUser() user: AuthUser,
    @Query() query: ListViewingsQuery,
  ): Promise<Paginated<ViewingDto>> {
    return this.viewings.findMine(user, query);
  }

  @Post(':id/respond')
  @HttpCode(200)
  @Roles('LANDLORD')
  @ApiOperation({
    summary:
      'Chủ trọ phản hồi: ACCEPT (xác nhận), DECLINE (từ chối kèm lý do), APPROVE_CANCEL (xác nhận hủy)',
  })
  @ApiEnvelope(ViewingDto)
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'RENTAL_INVALID_TRANSITION' })
  respond(
    @CurrentUser('sub') ownerId: string,
    @Param('id', idPipe) id: string,
    @Body() dto: RespondViewingDto,
  ): Promise<ViewingDto> {
    return this.viewings.respond(ownerId, id, dto);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @Roles('TENANT')
  @ApiOperation({
    summary:
      'Người thuê hủy lịch (hủy ngay khi chưa xác nhận; chuyển chờ chủ trọ xác nhận hủy khi đã xác nhận)',
  })
  @ApiEnvelope(ViewingDto)
  cancel(
    @CurrentUser('sub') tenantId: string,
    @Param('id', idPipe) id: string,
  ): Promise<ViewingDto> {
    return this.viewings.cancelByTenant(tenantId, id);
  }
}
