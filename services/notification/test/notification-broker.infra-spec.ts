import amqplib, { Channel, ChannelModel } from 'amqplib';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import type { DomainEvent } from '../src/messaging/domain-event';
import type { TestApp } from './helpers/create-test-app';
import { INFRA_TEST_SCHEMA, waitFor } from './helpers/infra';

/**
 * notification với RabbitMQ THẬT (vhost test, C38) và Postgres thật — T4.3:
 * - test 7 (`RE.NOTIFICATION/Component_Class_Design.md §3`, NFR08): sự kiện đến khi notification dừng nằm chờ trong
 *   queue; bật lại thì thông báo đến đủ, queue về 0. "Dừng" = đóng app (consumer ngừng nhận), "bật" = dựng app mới.
 * - E9: message không phải JSON và payload sai quy tắc vào `<queue>.dlq` (header `x-death`), message tốt phía sau vẫn
 *   thành thông báo (consumer không kẹt).
 * Queue tạm `notification.infra-test.<rand>` (+ `.dlq`) không bind `domain.events`: test gửi thẳng vào queue, không
 * nhận sự kiện của test khác.
 */
const DLX = 'domain.events.dlx';
const QUEUE = `notification.infra-test.${randomUUID().slice(0, 8)}`;
const DLQ = `${QUEUE}.dlq`;
const ENV_NAMES = ['RABBITMQ_QUEUE', 'RABBITMQ_MAX_RETRIES', 'OUTBOX_RELAY_ENABLED'];
const EXAMPLES_DIR = resolve(__dirname, '..', '..', '..', 'contracts', 'events', 'examples');
type Payload = Record<string, unknown>;

describe('notification với RabbitMQ thật: dừng/bật lại, DLQ (T4.3)', () => {
  let pg: Client;
  let amqp: ChannelModel;
  let channel: Channel;
  let t: TestApp | undefined;

  const event = (eventType: string, payload: Payload): DomainEvent<Payload> => {
    const e = JSON.parse(
      readFileSync(resolve(EXAMPLES_DIR, `${eventType}.v1.json`), 'utf8'),
    ) as DomainEvent<Payload>;
    return {
      ...e,
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
      payload: { ...e.payload, ...payload },
    };
  };
  const send = (body: unknown) =>
    channel.sendToQueue(
      QUEUE,
      Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
      { persistent: true, contentType: 'application/json' },
    );
  const ready = async (queue: string) => (await channel.checkQueue(queue)).messageCount;
  const countFor = async (userIds: string[]) =>
    Number(
      (
        await pg.query(
          `SELECT count(*)::int AS n FROM notifications WHERE user_id = ANY($1::uuid[])`,
          [userIds],
        )
      ).rows[0].n,
    );

  /** Bật notification: dựng app đọc QUEUE (consumer bắt đầu ở onApplicationBootstrap). */
  async function startNotification(): Promise<TestApp> {
    process.env.RABBITMQ_QUEUE = QUEUE;
    const { createTestApp } = await import('./helpers/create-test-app');
    return createTestApp();
  }

  beforeAll(async () => {
    pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    await pg.query(`DROP SCHEMA IF EXISTS ${INFRA_TEST_SCHEMA} CASCADE`);
    await pg.query(`CREATE SCHEMA ${INFRA_TEST_SCHEMA}`);
    Object.assign(process.env, {
      SERVICE_NAME: 'notification',
      OUTBOX_RELAY_ENABLED: 'false',
      RABBITMQ_MAX_RETRIES: '1',
    });
    // Migration bằng một app KHÔNG đọc queue (consumer chạy trước khi có bảng sẽ đẩy message vào DLQ)
    delete process.env.RABBITMQ_QUEUE;
    const { createTestApp } = await import('./helpers/create-test-app');
    const migrator = await createTestApp();
    await migrator.app.get(DataSource).runMigrations();
    await migrator.app.close();

    amqp = await amqplib.connect(process.env.RABBITMQ_URL as string);
    channel = await amqp.createChannel();
    await channel.assertExchange(DLX, 'direct', { durable: true });
    await channel.assertQueue(DLQ, { durable: false });
    await channel.bindQueue(DLQ, DLX, QUEUE);
    await channel.assertQueue(QUEUE, {
      durable: false,
      arguments: { 'x-dead-letter-exchange': DLX, 'x-dead-letter-routing-key': QUEUE },
    });
  });

  afterAll(async () => {
    await t?.app.close();
    await channel?.deleteQueue(QUEUE).catch(() => undefined);
    await channel?.deleteQueue(DLQ).catch(() => undefined);
    await amqp?.close().catch(() => undefined);
    await pg?.query(`DROP SCHEMA IF EXISTS ${INFRA_TEST_SCHEMA} CASCADE`).catch(() => undefined);
    await pg?.end();
    for (const name of ENV_NAMES) delete process.env[name];
    process.env.SERVICE_NAME = 'template-nest-test';
  });

  it('test 7: sự kiện đến khi notification dừng nằm chờ trong queue; bật lại thì đủ thông báo, queue về 0', async () => {
    // Đang dừng: không có consumer, 5 sự kiện vào queue
    const first = Array.from({ length: 5 }, () => randomUUID());
    for (const userId of first) send(event('identity.registered', { userId }));
    await waitFor(async () => (await ready(QUEUE)) === 5, '5 message chờ trong queue');

    // Bật: xử lý hết phần dồn
    t = await startNotification();
    await waitFor(async () => (await countFor(first)) === 5, '5 thông báo WELCOME', 15_000);
    await waitFor(async () => (await ready(QUEUE)) === 0, 'queue về 0');

    // Dừng lần hai giữa chừng, thêm 3 sự kiện: chờ trong queue, không mất
    await t.app.close();
    t = undefined;
    const second = Array.from({ length: 3 }, () => randomUUID());
    for (const tenantId of second) send(event('payment.deposited', { tenantId }));
    await waitFor(async () => (await ready(QUEUE)) === 3, '3 message chờ trong queue');
    expect(await countFor(second)).toBe(0);

    t = await startNotification();
    await waitFor(async () => (await countFor(second)) === 3, '3 thông báo DEPOSIT_PAID', 15_000);
    await waitFor(async () => (await ready(QUEUE)) === 0, 'queue về 0 sau khi bật lại');
    expect(await countFor(first)).toBe(5); // không xử lý lại phần đã xong
  });

  it('E9: message hỏng vào .dlq (x-death), message tốt phía sau vẫn thành thông báo', async () => {
    t ??= await startNotification();
    const dlqBefore = await ready(DLQ);
    const good = randomUUID();
    send('day khong phai JSON');
    send(event('payment.deposited', { tenantId: randomUUID(), amountVnd: 'abc' }));
    send(event('identity.registered', { userId: good }));

    await waitFor(async () => (await countFor([good])) === 1, 'thông báo của message tốt', 15_000);
    await waitFor(async () => (await ready(DLQ)) === dlqBefore + 2, '2 message hỏng trong .dlq');
    expect(await ready(QUEUE)).toBe(0);

    const dead = await channel.get(DLQ, { noAck: false });
    expect(dead).not.toBe(false);
    if (dead) {
      expect(dead.properties.headers?.['x-death']).toBeDefined();
      channel.nack(dead, false, true);
    }
  });
});
