import type { EntityManager } from 'typeorm';
import type { DomainEvent } from '../../messaging/domain-event';
import { EventHandlerRegistry } from '../../messaging/event-handler.registry';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import type { NotificationService } from '../services/notification.service';
import { DomainEventsHandler } from './domain-events.handler';
import { HANDLED_EVENT_TYPES } from './message-templates';

const USER_ID = '7c1e2d34-5b6a-4f70-9e81-2a3b4c5d6e7f';

describe('DomainEventsHandler', () => {
  const created = [{ id: 'n-1' }];
  const createMany = jest.fn().mockResolvedValue(created);
  const emitNotifications = jest.fn();
  const registry = new EventHandlerRegistry();
  const handler = new DomainEventsHandler(
    registry,
    { createMany } as unknown as NotificationService,
    { emitNotifications } as unknown as RealtimeGateway,
  );
  handler.onModuleInit();
  beforeEach(() => jest.clearAllMocks());

  it('đăng ký đúng 18 loại sự kiện của API_Spec §2', () => {
    expect(registry.eventTypes().sort()).toEqual([...HANDLED_EVENT_TYPES].sort());
    expect(registry.eventTypes()).toHaveLength(18);
  });

  const welcome = (): DomainEvent<Record<string, unknown>> => ({
    eventId: 'e-1',
    eventType: 'identity.registered',
    version: 1,
    occurredAt: '2026-11-30T00:00:00Z',
    correlationId: 'c-1',
    producer: 'identity',
    payload: { userId: USER_ID, email: 'a@b.c', fullName: 'An', role: 'TENANT' },
  });

  it('trả việc sau commit: đẩy đúng các dòng vừa chèn; chưa đẩy khi còn trong transaction', async () => {
    const after = await registry.get('identity.registered')?.(welcome(), {} as EntityManager);
    expect(typeof after).toBe('function');
    expect(emitNotifications).not.toHaveBeenCalled();
    await (after as () => void)();
    expect(emitNotifications).toHaveBeenCalledWith(created);
  });

  it('không chèn dòng mới (trùng) -> không có việc sau commit', async () => {
    createMany.mockResolvedValueOnce([]);
    const after = await registry.get('identity.registered')?.(welcome(), {} as EntityManager);
    expect(after).toBeUndefined();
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
