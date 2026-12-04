import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { createUuidParamPipe } from '../../common/errors/uuid-param.pipe';
import { ApiEnvelope } from '../../common/response/api-envelope.decorator';
import { PageQueryDto } from '../../common/response/page-query.dto';
import type { Paginated } from '../../common/response/response-meta';
import { RefundDto } from '../dto/payout.dto';
import { PayoutQueryService } from '../services/payout-query.service';
import { RefundService } from '../services/refund.service';

/**
 * Yêu cầu hoàn tiền của người thuê: xem trạng thái, lý do từ chối, bill chuyển khoản và xác nhận đã nhận.
 * [cần xác nhận] chưa có trong RE.PAYOUT — cùng luồng với lệnh rút của chủ trọ. Gateway: `/api/v1/payments/*`.
 */
@ApiTags('payments')
@ApiBearerAuth()
@Controller('payments/refunds')
export class RefundsController {
  constructor(
    private readonly refunds: RefundService,
    private readonly queries: PayoutQueryService,
  ) {}

  @Get('mine')
  @Roles('TENANT')
  @ApiOperation({ summary: 'Yêu cầu hoàn tiền của tôi (kèm link xem bill) [cần xác nhận]' })
  @ApiEnvelope(RefundDto, { isArray: true })
  mine(
    @CurrentUser('sub') tenantId: string,
    @Query() query: PageQueryDto,
  ): Promise<Paginated<RefundDto>> {
    return this.queries.myRefunds(tenantId, query);
  }

  @Post(':id/confirm-received')
  @HttpCode(200)
  @Roles('TENANT')
  @ApiOperation({
    summary: 'Người thuê xác nhận đã nhận tiền hoàn đã hoàn tất (gọi lại vẫn 200) [cần xác nhận]',
  })
  @ApiEnvelope(RefundDto)
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description: 'PAYMENT_PAYOUT_NOT_FOUND (không có hoặc không thuộc người gọi)',
  })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'PAYMENT_PAYOUT_INVALID_STATUS: yêu cầu chưa hoàn tất',
  })
  confirmReceived(
    @CurrentUser('sub') tenantId: string,
    @Param('id', createUuidParamPipe('id')) id: string,
  ): Promise<RefundDto> {
    return this.refunds.confirmReceived(tenantId, id);
  }
}
