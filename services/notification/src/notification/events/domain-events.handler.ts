import { Injectable, OnModuleInit } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { DomainEvent } from '../../messaging/domain-event';
import { EventHandlerRegistry } from '../../messaging/event-handler.registry';
import { NotificationService } from '../services/notification.service';
import { HANDLED_EVENT_TYPES, renderNotifications } from './message-templates';

type Payload = Record<string, unknown>;

/**
 * Nghe queue `notification.events` (`RE.NOTIFICATION/API_Spec.md §2`): mỗi sự kiện → `renderNotifications` →
 * ghi bằng `manager` của consumer (cùng transaction với `processed_events`). Payload thiếu người nhận hoặc loại lạ
 * ném `NonRetryableEventError` → DLQ ngay.
 *
 * `EventHandlerRegistry` chỉ nhận MỘT handler mỗi `eventType`: phần chat (T4.4b) cần `identity.registered` để ghi
 * `user_snapshots` thì gọi thêm ở `onEvent` dưới đây (cùng `manager`), không đăng ký handler thứ hai (C36).
 */
@Injectable()
export class DomainEventsHandler implements OnModuleInit {
  constructor(
    private readonly registry: EventHandlerRegistry,
    private readonly notifications: NotificationService,
  ) {}

  onModuleInit(): void {
    for (const eventType of HANDLED_EVENT_TYPES) {
      this.registry.on<Payload>(eventType, (event, manager) => this.onEvent(event, manager));
    }
  }

  async onEvent(event: DomainEvent<Payload>, manager: EntityManager): Promise<void> {
    await this.notifications.createMany(manager, renderNotifications(event), event.eventId);
  }
}
