import { JwtService } from '@nestjs/jwt';
import type { ConsumeMessage } from 'amqplib';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from 'pg';
import { io, Socket } from 'socket.io-client';
import { DataSource } from 'typeorm';
import type { DomainEvent } from '../src/messaging/domain-event';
import { EventConsumer } from '../src/messaging/event.consumer';
import type { TestApp } from './helpers/create-test-app';
import { INFRA_TEST_SCHEMA } from './helpers/infra';

/**
 * Đẩy thông báo realtime (T4.4a, `RE.CHAT/API_Spec.md §3`, `RE.NOTIFICATION §3`) với Postgres thật và Socket.IO
 * thật: app lắng nghe cổng ngẫu nhiên, client `socket.io-client` kết nối `/ws` như trình duyệt (chỉ websocket).
 * Sự kiện giao thẳng vào `EventConsumer.handle` (cùng đường với RabbitMQ, gồm cả việc sau commit).
 */
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const ISSUER = 'realestate-identity-test';
const ENV_NAMES = ['JWT_PUBLIC_KEY', 'JWT_ISSUER', 'RABBITMQ_QUEUE', 'OUTBOX_RELAY_ENABLED'];
const EXAMPLES_DIR = resolve(__dirname, '..', '..', '..', 'contracts', 'events', 'examples');
/** Thời gian chờ để khẳng định "không nhận được gì" (sau khi người nhận đúng đã nhận). */
const QUIET_MS = 300;

type Payload = Record<string, unknown>;
interface Pushed {
  id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, string>;
  readAt: string | null;
  createdAt: string;
}
interface HandshakeError extends Error {
  data?: { code?: string };
}

describe('notification realtime (Socket.IO /ws) với hạ tầng thật', () => {
  let t: TestApp;
  let pg: Client;
  let consumer: EventConsumer;
  let url: string;
  const sockets: Socket[] = [];
  const jwt = new JwtService();
  const sign = (sub: string, role: string, extra: Record<string, unknown> = {}) =>
    jwt.sign(
      { sub, roles: [role], ...extra },
      {
        privateKey,
        algorithm: 'RS256',
        issuer: ISSUER,
        ...(extra.exp === undefined && { expiresIn: '1h' }),
      },
    );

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

  /** Mở socket như trình duyệt; resolve khi đã kết nối, reject với lỗi bắt tay. */
  const open = (auth: Payload, transports: string[] = ['websocket']) =>
    new Promise<Socket>((ok, fail) => {
      const s = io(url, { path: '/ws', transports, auth, reconnection: false, forceNew: true });
      sockets.push(s);
      s.once('connect', () => ok(s));
      s.once('connect_error', (err) => fail(err));
    });
  /** Socket đã kết nối kèm hộp thư gom sự kiện `notification`. */
  const client = async (token: string) => {
    const socket = await open({ token });
    const inbox: Pushed[] = [];
    socket.on('notification', (n: Pushed) => inbox.push(n));
    return { socket, inbox };
  };
  const waitFor = async (check: () => boolean, what: string, timeoutMs = 3000) => {
    const until = Date.now() + timeoutMs;
    while (!check()) {
      if (Date.now() > until) throw new Error(`Hết giờ chờ: ${what}`);
      await sleep(20);
    }
  };
  const handshakeCode = async (auth: Payload, transports?: string[]) =>
    open(auth, transports).then(
      () => 'connected',
      (err: HandshakeError) => err.data?.code ?? err.message,
    );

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
    await t.app.get(DataSource).runMigrations();
    consumer = t.app.get(EventConsumer);
    await t.app.listen(0);
    const { port } = t.app.getHttpServer().address() as AddressInfo;
    url = `http://127.0.0.1:${port}`;
  });

  afterEach(() => {
    for (const s of sockets.splice(0)) s.disconnect();
  });

  afterAll(async () => {
    await t?.app.close();
    await pg?.query(`DROP SCHEMA IF EXISTS ${INFRA_TEST_SCHEMA} CASCADE`).catch(() => undefined);
    await pg?.end();
    for (const name of ENV_NAMES) delete process.env[name];
    process.env.SERVICE_NAME = 'template-nest-test';
  });

  describe('bắt tay', () => {
    it('thiếu token -> connect_error AUTH_TOKEN_MISSING', async () => {
      expect(await handshakeCode({})).toBe('AUTH_TOKEN_MISSING');
    });

    it('token sai chữ ký -> AUTH_TOKEN_INVALID', async () => {
      const forged = jwt.sign(
        { sub: randomUUID(), roles: ['TENANT'] },
        { secret: 'khac', expiresIn: '1h' },
      );
      expect(await handshakeCode({ token: forged })).toBe('AUTH_TOKEN_INVALID');
    });

    it('token hết hạn -> AUTH_TOKEN_EXPIRED', async () => {
      const expired = sign(randomUUID(), 'TENANT', { exp: Math.floor(Date.now() / 1000) - 60 });
      expect(await handshakeCode({ token: expired })).toBe('AUTH_TOKEN_EXPIRED');
    });

    it('token đúng -> kết nối được', async () => {
      expect(await handshakeCode({ token: sign(randomUUID(), 'TENANT') })).toBe('connected');
    });

    it('long-polling bị từ chối (chỉ websocket, C39)', async () => {
      expect(await handshakeCode({ token: sign(randomUUID(), 'TENANT') }, ['polling'])).not.toBe(
        'connected',
      );
    });
  });

  describe('đẩy sau commit', () => {
    it('A nhận thông báo của mình (giống phần tử GET /notifications); B không nhận', async () => {
      const aId = randomUUID();
      const a = await client(sign(aId, 'TENANT'));
      const b = await client(sign(randomUUID(), 'TENANT'));

      expect(await deliver(event('payment.deposited', { tenantId: aId }))).toBe('processed');
      await waitFor(() => a.inbox.length === 1, 'A nhận thông báo');
      await sleep(QUIET_MS);

      expect(b.inbox).toHaveLength(0);
      expect(a.inbox).toHaveLength(1);
      const listed = await t
        .http()
        .get('/api/v1/notifications')
        .set('Authorization', `Bearer ${sign(aId, 'TENANT')}`);
      expect(a.inbox[0]).toEqual(listed.body.data[0]);
      expect(a.inbox[0]).toMatchObject({ type: 'DEPOSIT_PAID', readAt: null });
    });

    it('thông báo theo vai trò tới mọi admin đang mở; người thuê nhận phần của mình', async () => {
      const tenantId = randomUUID();
      const tenant = await client(sign(tenantId, 'TENANT'));
      const admin1 = await client(sign(randomUUID(), 'ADMIN'));
      const admin2 = await client(sign(randomUUID(), 'ADMIN'));
      const other = await client(sign(randomUUID(), 'LANDLORD'));

      expect(await deliver(event('payment.late-payment-credited', { tenantId }))).toBe('processed');
      await waitFor(
        () => tenant.inbox.length === 1 && admin1.inbox.length === 1 && admin2.inbox.length === 1,
        'người thuê và hai admin nhận',
      );
      await sleep(QUIET_MS);

      expect(admin1.inbox[0].id).toBe(admin2.inbox[0].id);
      expect(admin1.inbox[0].id).not.toBe(tenant.inbox[0].id);
      expect(other.inbox).toHaveLength(0);
      expect(tenant.inbox).toHaveLength(1);
    });

    it('sự kiện giao lại (trùng) -> không đẩy lần hai', async () => {
      const aId = randomUUID();
      const a = await client(sign(aId, 'TENANT'));
      const e = event('payment.deposited', { tenantId: aId });

      expect(await deliver(e)).toBe('processed');
      await waitFor(() => a.inbox.length === 1, 'lần giao đầu');
      expect(await deliver(e)).toBe('duplicate');
      await sleep(QUIET_MS);

      expect(a.inbox).toHaveLength(1);
    });

    it('payload sai -> DLQ, không ghi và không đẩy', async () => {
      const aId = randomUUID();
      const a = await client(sign(aId, 'TENANT'));

      expect(await deliver(event('payment.deposited', { tenantId: aId, amountVnd: -1 }))).toBe(
        'dead-lettered',
      );
      await sleep(QUIET_MS);

      expect(a.inbox).toHaveLength(0);
      expect(
        (
          await pg.query(`SELECT 1 FROM ${INFRA_TEST_SCHEMA}.notifications WHERE user_id = $1`, [
            aId,
          ])
        ).rowCount,
      ).toBe(0);
    });

    it('người dùng mở hai tab -> cả hai tab đều nhận', async () => {
      const aId = randomUUID();
      const tab1 = await client(sign(aId, 'TENANT'));
      const tab2 = await client(sign(aId, 'TENANT'));

      expect(await deliver(event('payment.deposited', { tenantId: aId }))).toBe('processed');
      await waitFor(() => tab1.inbox.length === 1 && tab2.inbox.length === 1, 'hai tab nhận');
    });
  });
});
