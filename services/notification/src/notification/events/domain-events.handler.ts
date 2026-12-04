import { Injectable, OnModuleInit } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { upsertUserSnapshot, type UserSnapshotInput } from '../../chat/events/user-snapshots';
import type { DomainEvent } from '../../messaging/domain-event';
import { AfterCommit, EventHandlerRegistry } from '../../messaging/event-handler.registry';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { NotificationService } from '../services/notification.service';
import { HANDLED_EVENT_TYPES, renderNotifications } from './message-templates';

type Payload = Record<string, unknown>;

/**
 * Nghe queue `notification.events` (`RE.NOTIFICATION/API_Spec.md §2`): mỗi sự kiện → `renderNotifications` →
 * ghi bằng `manager` của consumer (cùng transaction với `processed_events`). Payload thiếu người nhận hoặc loại lạ
 * ném `NonRetryableEventError` → DLQ ngay. Có dòng mới thì trả việc sau commit: đẩy WebSocket (T4.4a) — consumer chỉ
 * gọi khi transaction đã commit, nên sự kiện bị rollback hoặc trùng không đẩy gì.
 *
 * `EventHandlerRegistry` chỉ nhận MỘT handler mỗi `eventType`: phần chat (T4.4b) cần `identity.registered` để ghi
 * `user_snapshots` thì gọi thêm ở `onEvent` dưới đây (cùng `manager`), không đăng ký handler thứ hai (C36).
 */
@Injectable()
export class DomainEventsHandler implements OnModuleInit {
  constructor(
    private readonly registry: EventHandlerRegistry,
    private readonly notifications: NotificationService,
    private readonly realtime: RealtimeGateway,
  ) {}

  onModuleInit(): void {
    for (const eventType of HANDLED_EVENT_TYPES) {
      this.registry.on<Payload>(eventType, (event, manager) => this.onEvent(event, manager));
    }
  }

  async onEvent(
    event: DomainEvent<Payload>,
    manager: EntityManager,
  ): Promise<AfterCommit | undefined> {
    if (
      event.eventType === 'identity.registered' ||
      event.eventType === 'identity.profile-updated'
    ) {
      // Chat (T4.4b): bản chụp tên cho hội thoại, cùng transaction với thông báo chào mừng (C36)
      await upsertUserSnapshot(manager, event.payload as unknown as UserSnapshotInput);
    }
    const created = await this.notifications.createMany(
      manager,
      renderNotifications(event),
      event.eventId,
    );
    if (created.length === 0) return undefined;
    return () => this.realtime.emitNotifications(created);
  }
}
