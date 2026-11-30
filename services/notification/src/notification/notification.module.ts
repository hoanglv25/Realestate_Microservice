import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationsController } from './controllers/notifications.controller';
import { Notification } from './entities/notification.entity';
import { DomainEventsHandler } from './events/domain-events.handler';
import { NotificationService } from './services/notification.service';

/**
 * Thông báo trong ứng dụng (`RE.NOTIFICATION`, T4.2): nghe `notification.events`, 2 route công khai.
 * Đẩy WebSocket ở T4.4a (C35); chat ở `src/chat/` (T4.4b). `EventHandlerRegistry` đến từ module global của template.
 */
@Module({
  imports: [TypeOrmModule.forFeature([Notification])],
  controllers: [NotificationsController],
  providers: [NotificationService, DomainEventsHandler],
  exports: [NotificationService],
})
export class NotificationModule {}
