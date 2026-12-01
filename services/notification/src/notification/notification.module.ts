import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationsController } from './controllers/notifications.controller';
import { Notification } from './entities/notification.entity';
import { DomainEventsHandler } from './events/domain-events.handler';
import { RealtimeGateway } from './realtime/realtime.gateway';
import { NotificationService } from './services/notification.service';

/**
 * Thông báo trong ứng dụng (`RE.NOTIFICATION`, T4.2): nghe `notification.events`, 2 route công khai.
 * `RealtimeGateway` (Socket.IO `/ws`, T4.4a) đẩy thông báo sau commit; chat ở `src/chat/` (T4.4b) dùng lại qua export.
 * `EventHandlerRegistry` và `JwtTokenVerifier` đến từ module global của template.
 */
@Module({
  imports: [TypeOrmModule.forFeature([Notification])],
  controllers: [NotificationsController],
  providers: [NotificationService, DomainEventsHandler, RealtimeGateway],
  exports: [NotificationService, RealtimeGateway],
})
export class NotificationModule {}
