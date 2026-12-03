import { Body, Controller, Param, Put } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { InternalApi } from '../../common/auth/internal-api.decorator';
import { createUuidParamPipe } from '../../common/errors/uuid-param.pipe';
import { OwnerRestrictionDto } from '../dto/internal-listing.dto';
import { OwnerRestrictionService } from '../services/owner-restriction.service';

/**
 * API NỘI BỘ theo chủ trọ (/internal/owners/...): chỉ rental gọi (S1). Hợp đồng: `listing-internal.v1.yaml`.
 * Bật / tắt cờ chặn đăng tin khi chủ trọ bị cảnh cáo bảo trì (2026-12-03).
 */
@ApiExcludeController()
@InternalApi('rental')
@Controller('internal/owners')
export class OwnersInternalController {
  constructor(private readonly restrictions: OwnerRestrictionService) {}

  @Put(':ownerId/restriction')
  setRestriction(
    @Param('ownerId', createUuidParamPipe('ownerId')) ownerId: string,
    @Body() dto: OwnerRestrictionDto,
  ): Promise<{ ownerId: string; maintenanceBlocked: boolean }> {
    return this.restrictions.set(ownerId, dto.maintenanceBlocked);
  }
}
