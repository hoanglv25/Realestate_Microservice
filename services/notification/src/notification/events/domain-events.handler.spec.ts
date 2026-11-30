import type { EntityManager } from 'typeorm';
import type { DomainEvent } from '../../messaging/domain-event';
import { EventHandlerRegistry } from '../../messaging/event-handler.registry';
import type { NotificationService } from '../services/notification.service';
import { DomainEventsHandler } from './domain-events.handler';
import { HANDLED_EVENT_TYPES } from './message-templates';

const USER_ID = '7c1e2d34-5b6a-4f70-9e81-2a3b4c5d6e7f';

describe('DomainEventsHandler', () => {
  const createMany = jest.fn().mockResolvedValue(1);
  const registry = new EventHandlerRegistry();
  const handler = new DomainEventsHandler(registry, {
    createMany,
  } as unknown as NotificationService);
  handler.onModuleInit();

  it('đăng ký đúng 18 loại sự kiện của API_Spec §2', () => {
    expect(registry.eventTypes().sort()).toEqual([...HANDLED_EVENT_TYPES].sort());
    expect(registry.eventTypes()).toHaveLength(18);
  });

  it('ghi thông báo bằng manager của consumer, gắn eventId làm source_event_id', async () => {
    const manager = {} as EntityManager;
    const event: DomainEvent<Record<string, unknown>> = {
      eventId: 'e-1',
      eventType: 'identity.registered',
      version: 1,
      occurredAt: '2026-11-30T00:00:00Z',
      correlationId: 'c-1',
      producer: 'identity',
      payload: { userId: USER_ID, email: 'a@b.c', fullName: 'An', role: 'TENANT' },
    };
    await registry.get('identity.registered')?.(event, manager);
    expect(createMany).toHaveBeenCalledWith(
      manager,
      [expect.objectContaining({ userId: USER_ID, type: 'WELCOME' })],
      'e-1',
    );
  });
});
