import { JwtService } from '@nestjs/jwt';
import type { ConsumeMessage } from 'amqplib';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import type { DomainEvent } from '../src/messaging/domain-event';
import { EventConsumer } from '../src/messaging/event.consumer';
import { renderNotifications } from '../src/notification/events/message-templates';
import { NotificationService } from '../src/notification/services/notification.service';
import type { TestApp } from './helpers/create-test-app';
import { INFRA_TEST_SCHEMA } from './helpers/infra';

/**
 * notification với Postgres thật (schema riêng). Sự kiện giao thẳng vào `EventConsumer.handle` (cùng transaction
 * `processed_events` như khi nhận từ RabbitMQ); consumer không đọc queue (`RABBITMQ_QUEUE` trống).
 *
 * DoD T4.2: test 2, 4, 5, 6 ở `RE.NOTIFICATION/Component_Class_Design.md §3`; số truy vấn theo `Processing_Flow.md §3`.
 */
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const ISSUER = 'realestate-identity-test';
const ENV_NAMES = ['JWT_PUBLIC_KEY', 'JWT_ISSUER', 'RABBITMQ_QUEUE', 'OUTBOX_RELAY_ENABLED'];
const EXAMPLES_DIR = resolve(__dirname, '..', '..', '..', 'contracts', 'events', 'examples');

type Payload = Record<string, unknown>;
interface Item {
  id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, string>;
  readAt: string | null;
  createdAt: string;
}

describe('notification với hạ tầng thật', () => {
  let t: TestApp;
  let pg: Client;
  let ds: DataSource;
  let consumer: EventConsumer;
  const queries: string[] = [];
  const jwt = new JwtService();
  const sign = (sub: string, role: string) =>
    jwt.sign(
      { sub, roles: [role] },
      { privateKey, algorithm: 'RS256', issuer: ISSUER, expiresIn: '1h' },
    );

  /** Sự kiện từ `contracts/events/examples`, đổi eventId và payload theo test. */
  const event = (
    eventType: string,
    payload: Payload,
    eventId = randomUUID(),
  ): DomainEvent<Payload> => {
    const e = JSON.parse(
      readFileSync(resolve(EXAMPLES_DIR, `${eventType}.v1.json`), 'utf8'),
    ) as DomainEvent<Payload>;
    return {
      ...e,
      eventId,
      occurredAt: new Date().toISOString(),
      payload: { ...e.payload, ...payload },
    };
  };
  const deliver = (e: DomainEvent<Payload>) =>
    consumer.handle({
      content: Buffer.from(JSON.stringify(e)),
      fields: { routingKey: e.eventType },
      properties: {},
    } as unknown as ConsumeMessage);

  const rows = async (where: string, params: unknown[]) =>
    (await pg.query(`SELECT * FROM notifications WHERE ${where} ORDER BY created_at`, params)).rows;
  const get = (token: string, path: string) =>
    t.http().get(path).set('Authorization', `Bearer ${token}`);
  const read = (token: string, id: string) =>
    t.http().patch(`/api/v1/notifications/${id}/read`).set('Authorization', `Bearer ${token}`);

  async function countQueries(call: () => Promise<unknown>): Promise<number> {
    queries.length = 0;
    await call();
    return queries.filter((q) => !/^(START TRANSACTION|COMMIT|ROLLBACK)/i.test(q.trim())).length;
  }

  beforeAll(async () => {
    pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    await pg.query(`DROP SCHEMA IF EXISTS ${INFRA_TEST_SCHEMA} CASCADE`);
    await pg.query(`CREATE SCHEMA ${INFRA_TEST_SCHEMA}`);
    Object.assign(process.env, {
      SERVICE_NAME: 'notification',
      JWT_PUBLIC_KEY: publicKey,
      JWT_ISSUER: ISSUER,
      OUTBOX_RELAY_ENABLED: 'false',
    });
    delete process.env.RABBITMQ_QUEUE;
    const { createTestApp } = await import('./helpers/create-test-app');
    t = await createTestApp();
    ds = t.app.get(DataSource);
    await ds.runMigrations();
    consumer = t.app.get(EventConsumer);
    const noop = () => undefined;
    (ds as unknown as { logger: unknown }).logger = {
      logQuery: (q: string) => queries.push(q),
      logQueryError: noop,
      logQuerySlow: noop,
      logSchemaBuild: noop,
      logMigration: noop,
      log: noop,
    };
  });

  afterAll(async () => {
    await t?.app.close();
    await pg?.query(`DROP SCHEMA IF EXISTS ${INFRA_TEST_SCHEMA} CASCADE`).catch(() => undefined);
    await pg?.end();
    for (const name of ENV_NAMES) delete process.env[name];
    process.env.SERVICE_NAME = 'template-nest-test';
  });

  describe('consumer', () => {
    it('test 2: cùng sự kiện giao hai lần -> một thông báo mỗi người nhận (US07)', async () => {
      const tenantId = randomUUID();
      const e = event('payment.deposited', { tenantId, ownerId: randomUUID(), amountVnd: 320_000 });

      expect(await deliver(e)).toBe('processed');
      expect(await deliver(e)).toBe('duplicate');

      const r = await rows('user_id = $1', [tenantId]);
      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({
        type: 'DEPOSIT_PAID',
        recipient_role: null,
        source_event_id: e.eventId,
        read_at: null,
      });
      expect(r[0].data).toMatchObject({ deepLink: `/deposits/${String(e.payload.depositId)}` });
      expect(r[0].body).toContain('320.000 đ');
    });

    it('test 2: hai người nhận (deposit-released), người thuê + quản trị viên (late-payment), giao lại vẫn đúng số dòng', async () => {
      const tenantId = randomUUID();
      const ownerId = randomUUID();
      const released = event('rental.deposit-released', { tenantId, ownerId, trigger: 'AUTO' });
      const late = event('payment.late-payment-credited', { tenantId });

      for (const e of [released, late, released, late]) await deliver(e);

      expect(
        (await rows('source_event_id = $1', [released.eventId])).map((r) => r.user_id).sort(),
      ).toEqual([ownerId, tenantId].sort());
      const lateRows = await rows('source_event_id = $1', [late.eventId]);
      expect(lateRows.map((r) => [r.user_id, r.recipient_role])).toEqual(
        expect.arrayContaining([
          [tenantId, null],
          [null, 'ADMIN'],
        ]),
      );
      expect(lateRows).toHaveLength(2);
    });

    it('lớp chống trùng thứ hai: processed_events mất dòng, giao lại không tạo trùng (UNIQUE source_event_id)', async () => {
      const tenantId = randomUUID();
      const late = event('payment.late-payment-credited', { tenantId });
      await deliver(late);
      await pg.query(`DELETE FROM processed_events WHERE event_id = $1`, [late.eventId]);

      expect(await deliver(late)).toBe('processed');
      expect(await rows('source_event_id = $1', [late.eventId])).toHaveLength(2);
      // createMany trả đúng các dòng MỚI (để đẩy WebSocket): không có khi cả hai đã tồn tại
      const service = t.app.get(NotificationService);
      const drafts = renderNotifications(late);
      expect(await ds.transaction((m) => service.createMany(m, drafts, late.eventId))).toEqual([]);
      const fresh = await ds.transaction((m) => service.createMany(m, drafts, randomUUID()));
      expect(fresh).toHaveLength(2);
      for (const n of fresh) {
        expect(n.id).toMatch(/^[0-9a-f-]{36}$/);
        expect(n.createdAt).toBeInstanceOf(Date);
        expect(n.readAt).toBeNull();
      }
      expect(fresh.map((n) => [n.userId, n.recipientRole])).toEqual(
        expect.arrayContaining([
          [tenantId, null],
          [null, 'ADMIN'],
        ]),
      );
    });

    it('payload thiếu người nhận -> DLQ ngay (không thử lại), không ghi dòng nào', async () => {
      const e = event('payment.deposited', { tenantId: undefined });
      expect(await deliver(e)).toBe('dead-lettered');
      expect(await rows('source_event_id = $1', [e.eventId])).toHaveLength(0);
    });

    it.each<[string, Payload]>([
      ['payment.deposited', { amountVnd: 'abc' }],
      ['payment.deposited', { amountVnd: 0 }],
      ['rental.viewing-cancelled', { reason: 'XYZ' }],
      ['payment.withdrawal-requested', { withdrawalId: 'khong-phai-uuid' }],
    ])(
      'test 3: %s với %j -> DLQ ngay, không ghi dòng, không ghi processed_events',
      async (type, over) => {
        const e = event(type, { tenantId: randomUUID(), ownerId: randomUUID(), ...over });
        expect(await deliver(e)).toBe('dead-lettered');
        expect(await rows('source_event_id = $1', [e.eventId])).toHaveLength(0);
        const processed = await pg.query(`SELECT 1 FROM processed_events WHERE event_id = $1`, [
          e.eventId,
        ]);
        expect(processed.rowCount).toBe(0);
      },
    );

    it('trường lạ trong payload được bỏ qua: vẫn tạo thông báo', async () => {
      const tenantId = randomUUID();
      const e = event('payment.deposited', { tenantId, newOptionalField: 'x' });
      expect(await deliver(e)).toBe('processed');
      expect(await rows('user_id = $1', [tenantId])).toHaveLength(1);
    });

    it('số truy vấn mỗi sự kiện: processed_events + một INSERT nhiều dòng = 2', async () => {
      const e = event('rental.deposit-released', { tenantId: randomUUID(), ownerId: randomUUID() });
      expect(await countQueries(() => deliver(e))).toBe(2);
    });
  });

  describe('API', () => {
    const a = { id: randomUUID(), token: '' };
    const b = { id: randomUUID(), token: '' };
    const admin = { id: randomUUID(), token: '' };
    const admin2 = { id: randomUUID(), token: '' };
    let aIds: string[] = [];
    let bId = '';
    let roleId = '';

    beforeAll(async () => {
      a.token = sign(a.id, 'TENANT');
      b.token = sign(b.id, 'LANDLORD');
      admin.token = sign(admin.id, 'ADMIN');
      admin2.token = sign(admin2.id, 'ADMIN');
      // A: 3 thông báo theo thứ tự thời gian; B: 1; vai trò ADMIN: 1
      for (const type of [
        'rental.deposit-created',
        'payment.deposited',
        'rental.release-reminder',
      ]) {
        await deliver(event(type, { tenantId: a.id }));
        await new Promise((r) => setTimeout(r, 5));
      }
      await deliver(event('payment.withdrawal-completed', { ownerId: b.id }));
      await deliver(event('payment.withdrawal-requested', { ownerId: b.id }));
      aIds = (await rows('user_id = $1', [a.id])).map((r) => r.id as string);
      bId = (await rows('user_id = $1', [b.id]))[0].id as string;
      roleId = (await rows(`recipient_role = 'ADMIN' AND type = 'WITHDRAWAL_REQUESTED'`, []))[0]
        .id as string;
    });

    it('không có token -> 401', async () => {
      await t.http().get('/api/v1/notifications').expect(401);
    });

    it('test 6: chỉ thông báo của người gọi, mới nhất trước, đúng hình dạng', async () => {
      const res = await get(a.token, '/api/v1/notifications').expect(200);
      const items = res.body.data as Item[];
      expect(items.map((i) => i.id)).toEqual([...aIds].reverse());
      expect(items.map((i) => i.type)).toEqual([
        'RELEASE_REMINDER',
        'DEPOSIT_PAID',
        'DEPOSIT_CREATED',
      ]);
      expect(Object.keys(items[0]).sort()).toEqual(
        ['body', 'createdAt', 'data', 'id', 'readAt', 'title', 'type'].sort(),
      );
      expect(res.body.meta).toMatchObject({ page: 1, total: 3 });
    });

    it('test 6: phân trang', async () => {
      const p2 = await get(a.token, '/api/v1/notifications?page=2&pageSize=2').expect(200);
      expect((p2.body.data as Item[]).map((i) => i.id)).toEqual([aIds[0]]);
      expect(p2.body.meta).toMatchObject({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
    });

    it('test 6: thông báo theo vai trò chỉ ADMIN thấy', async () => {
      const ids = (r: { body: { data: Item[] } }) => r.body.data.map((i) => i.id);
      expect(ids(await get(admin.token, '/api/v1/notifications').expect(200))).toContain(roleId);
      expect(ids(await get(b.token, '/api/v1/notifications').expect(200))).toEqual([bId]);
    });

    it('test 4: người B đánh dấu thông báo của A -> 404 (không lộ tồn tại)', async () => {
      const res = await read(b.token, aIds[0]).expect(404);
      expect(res.body.error.code).toBe('NOTIFICATION_NOT_FOUND');
      await read(b.token, randomUUID()).expect(404);
      await read(a.token, roleId).expect(404); // không phải ADMIN
      expect((await rows('id = $1', [aIds[0]]))[0].read_at).toBeNull();
    });

    it('id không phải UUID -> 400', async () => {
      await read(a.token, 'abc').expect(400);
    });

    it('test 5: đánh dấu đã đọc hai lần -> 200, read_at không đổi', async () => {
      const first = await read(a.token, aIds[1]).expect(200);
      expect(first.body.data.readAt).not.toBeNull();
      await new Promise((r) => setTimeout(r, 20));
      const second = await read(a.token, aIds[1]).expect(200);
      expect(second.body.data.readAt).toBe(first.body.data.readAt);
    });

    it('test 6: unread=true bỏ thông báo đã đọc', async () => {
      const res = await get(a.token, '/api/v1/notifications?unread=true').expect(200);
      expect((res.body.data as Item[]).map((i) => i.id)).not.toContain(aIds[1]);
      expect(res.body.meta.total).toBe(2);
    });

    it('một quản trị viên đánh dấu thông báo vai trò -> đã đọc với mọi quản trị viên', async () => {
      await read(admin.token, roleId).expect(200);
      const res = await get(admin2.token, '/api/v1/notifications?unread=true').expect(200);
      expect((res.body.data as Item[]).map((i) => i.id)).not.toContain(roleId);
    });

    it('số truy vấn: danh sách ≤ 2 (count + data); đánh dấu 1 (lần đầu), 2 (đã đọc)', async () => {
      // TypeORM bỏ câu count khi trang đầu ít dòng hơn pageSize -> 1; trang có cắt -> 2
      expect(await countQueries(() => get(a.token, '/api/v1/notifications').expect(200))).toBe(1);
      expect(
        await countQueries(() => get(a.token, '/api/v1/notifications?pageSize=1').expect(200)),
      ).toBe(2);
      expect(await countQueries(() => read(a.token, aIds[2]).expect(200))).toBe(1);
      expect(await countQueries(() => read(a.token, aIds[2]).expect(200))).toBe(2);
    });
  });
});
