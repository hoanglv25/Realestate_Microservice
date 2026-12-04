import { Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiNotFoundResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../common/auth/authenticated-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { createUuidParamPipe } from '../../common/errors/uuid-param.pipe';
import { ApiEnvelope } from '../../common/response/api-envelope.decorator';
import type { Paginated } from '../../common/response/response-meta';
import { ListNotificationsQuery, NotificationDto } from '../dto/notification.dto';
import { NotificationService } from '../services/notification.service';

const idPipe = createUuidParamPipe('id');

/** Thông báo: /api/v1/notifications (`RE.NOTIFICATION/API_Spec.md §1`, route 1–2). Mọi vai trò đã đăng nhập. */
@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationService) {}

  @Get()
  @ApiOperation({
    summary: 'Thông báo của tôi (ADMIN thấy thêm thông báo gửi quản trị viên), mới nhất trước',
  })
  @ApiEnvelope(NotificationDto, { isArray: true })
  list(
    @CurrentUser() user: AuthUser,
    @Query() query: ListNotificationsQuery,
  ): Promise<Paginated<NotificationDto>> {
    return this.notifications.list(user, query);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Đánh dấu đã đọc (gọi lại vẫn 200, readAt không đổi)' })
  @ApiEnvelope(NotificationDto)
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description: 'NOTIFICATION_NOT_FOUND (không có hoặc không thuộc người gọi)',
  })
  markRead(
    @CurrentUser() user: AuthUser,
    @Param('id', idPipe) id: string,
  ): Promise<NotificationDto> {
    return this.notifications.markRead(user, id);
  }
}
