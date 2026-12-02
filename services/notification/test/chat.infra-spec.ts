import { JwtService } from '@nestjs/jwt';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Client } from 'pg';
import { io, Socket } from 'socket.io-client';
import { DataSource } from 'typeorm';
import type { DomainEvent } from '../src/messaging/domain-event';
import { EventHandlerRegistry } from '../src/messaging/event-handler.registry';
import { expectEventMatchesContract } from './helpers/contracts';
import type { TestApp } from './helpers/create-test-app';
import { INFRA_TEST_SCHEMA, waitFor } from './helpers/infra';

/**
 * T4.4b chat (`RE.CHAT`) với Postgres THẬT và Socket.IO THẬT (client `socket.io-client` nối `/ws` của
 * `RealtimeGateway` T4.4a vào app đang listen).
 *
 * DoD: test 1–5 của `RE.CHAT/Component_Class_Design.md §3`; thêm: tự nhắn cho mình (400), kênh `SUPPORT` (admin thấy,
 * trả lời đầu tiên thành người tham gia), bản chụp tên từ `identity.registered` qua `DomainEventsHandler` (C36), số
 * truy vấn mỗi route (`RE.CHAT/Processing_Flow.md §5`, ngưỡng 6 của `non-functional-standards.md §1`).
 * Tin `message` tới phòng `user:<id>` của người tham gia (+ `role:ADMIN` với `SUPPORT`) — C40 đề xuất (a), chờ chốt.
 */
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const ISSUER = 'realestate-identity-test';
const ENV_NAMES = ['JWT_PUBLIC_KEY', 'JWT_ISSUER', 'OUTBOX_RELAY_ENABLED'];

interface TestUser {
  id: string;
  role: string;
  token: string;
}

describe('T4.4 chat (Postgres + Socket.IO thật)', () => {
  let t: TestApp;
  let pg: Client;
  let ds: DataSource;
  let baseUrl: string;
  const sockets: Socket[] = [];
  const queries: string[] = [];
  const jwt = new JwtService();
  const sign = (sub: string, role: string) =>
    jwt.sign(
      { sub, roles: [role] },
      { privateKey, algorithm: 'RS256', issuer: ISSUER, expiresIn: '1h' },
    );
  const user = (role: string): TestUser => {
    const id = randomUUID();
    return { id, role, token: sign(id, role) };
  };

  const as = (u: TestUser) => ({
    get: (path: string) => t.http().get(path).set('Authorization', `Bearer ${u.token}`),
    post: (path: string, body?: object) =>
      t
        .http()
        .post(path)
        .set('Authorization', `Bearer ${u.token}`)
        .send(body ?? {}),
  });
  const open = (u: TestUser, body: object) => as(u).post('/api/v1/conversations', body);
  const send = (u: TestUser, conversationId: string, text: string) =>
    as(u).post(`/api/v1/conversations/${conversationId}/messages`, { text });

  /** Socket.IO đúng như web sẽ nối: path `/ws`, chỉ WebSocket, token trong `auth`. */
  function connect(token: string): Socket {
    const s = io(baseUrl, {
      path: '/ws',
      transports: ['websocket'],
      auth: { token },
      reconnection: false,
      forceNew: true,
    });
    sockets.push(s);
    return s;
  }
  const connected = (s: Socket) =>
    new Promise<void>((resolve, reject) => {
      s.once('connect', () => resolve());
      s.once('connect_error', (err) => reject(err));
    });
  /** Gom sự kiện `message` của một socket. */
  const inbox = (s: Socket) => {
    const got: Array<Record<string, unknown>> = [];
    s.on('message', (m: Record<string, unknown>) => got.push(m));
    return got;
  };

  async function countQueries<T>(call: () => Promise<T>): Promise<{ n: number; result: T }> {
    queries.length = 0;
    const result = await call();
    const n = queries.filter(
      (q) =>
        !/^(START TRANSACTION|COMMIT|ROLLBACK)/i.test(q.trim()) &&
        !/published_at IS NULL|UPDATE outbox_events/i.test(q),
    ).length;
    return { n, result };
  }

  async function snapshot(userId: string, fullName: string, role: string): Promise<void> {
    const event: DomainEvent<Record<string, unknown>> = {
      eventId: randomUUID(),
      eventType: 'identity.registered',
      version: 1,
      occurredAt: new Date().toISOString(),
      correlationId: randomUUID(),
      producer: 'identity',
      payload: { userId, email: `${userId.slice(0, 8)}@test.local`, fullName, role },
    };
    expectEventMatchesContract(event);
    const handler = t.app.get(EventHandlerRegistry).get('identity.registered');
    expect(handler).toBeDefined();
    await ds.transaction((m) => handler!(event, m));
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
    await t.app.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}`;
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
    for (const s of sockets) s.disconnect();
    await t?.app.close();
    await pg?.query(`DROP SCHEMA IF EXISTS ${INFRA_TEST_SCHEMA} CASCADE`).catch(() => undefined);
    await pg?.end();
    for (const name of ENV_NAMES) delete process.env[name];
    process.env.SERVICE_NAME = 'template-nest-test';
  });

  describe('route 1 mở hội thoại', () => {
    it('test 2: mở hai lần cùng cặp, cùng tin -> một hội thoại (201 rồi 200); đồng thời vẫn một', async () => {
      const tenant = user('TENANT');
      const owner = user('LANDLORD');
      const listingId = randomUUID();
      const body = { type: 'TENANT_LANDLORD', participantId: owner.id, listingId };

      const first = await open(tenant, body);
      expect(first.status).toBe(201);
      expect(first.body.data).toMatchObject({ type: 'TENANT_LANDLORD', listingId });
      const again = await open(tenant, body);
      expect(again.status).toBe(200);
      expect(again.body.data.id).toBe(first.body.data.id);
      // Phía chủ trọ mở ngược lại cũng ra cùng hội thoại
      const reverse = await open(owner, { ...body, participantId: tenant.id });
      expect(reverse.body.data.id).toBe(first.body.data.id);

      // Tin khác -> hội thoại khác
      const other = await open(tenant, { ...body, listingId: randomUUID() });
      expect(other.status).toBe(201);
      expect(other.body.data.id).not.toBe(first.body.data.id);

      // 5 lời mở đồng thời cho một cặp + tin mới -> đúng một hội thoại
      const l2 = randomUUID();
      const results = await Promise.all(
        Array.from({ length: 5 }, () => open(tenant, { ...body, listingId: l2 })),
      );
      expect(new Set(results.map((r) => r.body.data.id)).size).toBe(1);
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    });

    it('tự nhắn cho mình -> 400 NOTIFICATION_SELF_CONVERSATION; thiếu participantId -> 400', async () => {
      const tenant = user('TENANT');
      const self = await open(tenant, { type: 'TENANT_LANDLORD', participantId: tenant.id });
      expect(self.status).toBe(400);
      expect(self.body.error.code).toBe('NOTIFICATION_SELF_CONVERSATION');
      const missing = await open(tenant, { type: 'TENANT_LANDLORD' });
      expect(missing.status).toBe(400);
      expect(missing.body.error.code).toBe('VALIDATION_FAILED');
    });

    it('test 9 (v1.5, B1): id viết hoa -> chính mình vẫn 400 SELF; người khác ra cùng hội thoại', async () => {
      const tenant = user('TENANT');
      const owner = user('LANDLORD');
      const self = await open(tenant, {
        type: 'TENANT_LANDLORD',
        participantId: tenant.id.toUpperCase(),
      });
      expect(self.status).toBe(400);
      expect(self.body.error.code).toBe('NOTIFICATION_SELF_CONVERSATION');

      const listingId = randomUUID();
      const first = await open(tenant, {
        type: 'TENANT_LANDLORD',
        participantId: owner.id,
        listingId,
      });
      expect(first.status).toBe(201);
      const upper = await open(tenant, {
        type: 'TENANT_LANDLORD',
        participantId: owner.id.toUpperCase(),
        listingId: listingId.toUpperCase(),
      });
      expect(upper.status).toBe(200);
      expect(upper.body.data.id).toBe(first.body.data.id);
      expect(upper.body.data.listingId).toBe(listingId);
    });

    it('không có token -> 401', async () => {
      const res = await t.http().post('/api/v1/conversations').send({ type: 'SUPPORT' });
      expect(res.status).toBe(401);
    });
  });

  describe('route 3, 4 tin nhắn', () => {
    it('test 1: người không tham gia đọc hoặc gửi -> 403; hội thoại không có -> 404', async () => {
      const tenant = user('TENANT');
      const owner = user('LANDLORD');
      const outsider = user('TENANT');
      const c = (await open(tenant, { type: 'TENANT_LANDLORD', participantId: owner.id })).body
        .data;

      const read = await as(outsider).get(`/api/v1/conversations/${c.id}/messages`);
      expect(read.status).toBe(403);
      expect(read.body.error.code).toBe('NOTIFICATION_CONVERSATION_FORBIDDEN');
      const write = await send(outsider, c.id, 'xin chào');
      expect(write.status).toBe(403);
      // Admin cũng không đọc được hội thoại TENANT_LANDLORD (chỉ SUPPORT)
      expect((await as(user('ADMIN')).get(`/api/v1/conversations/${c.id}/messages`)).status).toBe(
        403,
      );

      const missing = await as(tenant).get(`/api/v1/conversations/${randomUUID()}/messages`);
      expect(missing.status).toBe(404);
      expect(missing.body.error.code).toBe('NOTIFICATION_CONVERSATION_NOT_FOUND');
    });

    it('test 3: gửi tin -> 201, người còn lại nhận sự kiện message qua socket; 3 truy vấn; danh sách 2 truy vấn', async () => {
      const tenant = user('TENANT');
      const owner = user('LANDLORD');
      const outsider = user('TENANT');
      const c = (await open(tenant, { type: 'TENANT_LANDLORD', participantId: owner.id })).body
        .data;

      const ownerSocket = connect(owner.token);
      const outsiderSocket = connect(outsider.token);
      await Promise.all([connected(ownerSocket), connected(outsiderSocket)]);
      const ownerGot = inbox(ownerSocket);
      const outsiderGot = inbox(outsiderSocket);

      const { n, result: res } = await countQueries(() =>
        send(tenant, c.id, '  Phòng còn trống không ạ?  '),
      );
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        conversationId: c.id,
        senderId: tenant.id,
        text: 'Phòng còn trống không ạ?',
      });
      expect(n).toBe(4); // v1.3: + cập nhật đã đọc của người gửi

      await waitFor(() => ownerGot.length > 0, 'chủ trọ nhận sự kiện message');
      expect(ownerGot[0]).toMatchObject({ id: res.body.data.id, conversationId: c.id });
      expect(outsiderGot).toHaveLength(0);

      await send(owner, c.id, 'Còn bạn nhé');
      const { n: listN, result: list } = await countQueries(() =>
        as(tenant).get(`/api/v1/conversations/${c.id}/messages?pageSize=1`),
      );
      expect(list.status).toBe(200);
      expect(listN).toBe(2);
      expect(list.body.meta).toMatchObject({ page: 1, pageSize: 1, total: 2 });
      expect(list.body.data[0].text).toBe('Còn bạn nhé'); // mới nhất trước
    });

    it('tin rỗng hoặc quá 2000 ký tự -> 400', async () => {
      const tenant = user('TENANT');
      const c = (await open(tenant, { type: 'SUPPORT' })).body.data;
      expect((await send(tenant, c.id, '   ')).status).toBe(400);
      expect((await send(tenant, c.id, 'a'.repeat(2001))).status).toBe(400);
      expect((await send(tenant, c.id, 'a'.repeat(2000))).status).toBe(201);
    });

    it('hội thoại mở SAU khi kết nối socket vẫn nhận được tin', async () => {
      const tenant = user('TENANT');
      const owner = user('LANDLORD');
      const ownerSocket = connect(owner.token);
      await connected(ownerSocket);
      const got = inbox(ownerSocket);
      const c = (await open(tenant, { type: 'TENANT_LANDLORD', participantId: owner.id })).body
        .data;
      await send(tenant, c.id, 'tin đầu tiên');
      await waitFor(() => got.length > 0, 'nhận tin của hội thoại mới');
    });
  });

  describe('Socket.IO', () => {
    it('test 4: kết nối sai token hoặc không token -> bị từ chối', async () => {
      await expect(connected(connect('khong-phai-jwt'))).rejects.toBeDefined();
      await expect(connected(connect(''))).rejects.toBeDefined();
      const forged = jwt.sign(
        { sub: randomUUID(), roles: ['TENANT'] },
        { secret: 'khoa-gia', algorithm: 'HS256', issuer: ISSUER, expiresIn: '1h' },
      );
      await expect(connected(connect(forged))).rejects.toBeDefined();
    });

    /** Gom một loại sự kiện của một socket. */
    const collect = (s: Socket, event: string) => {
      const got: Array<Record<string, unknown>> = [];
      s.on(event, (e: Record<string, unknown>) => got.push(e));
      return got;
    };
    const quiet = () => new Promise((r) => setTimeout(r, 300));

    it('test 6 (v1.3): typing tới người còn lại; người ngoài gửi bị bỏ qua; dồn dập chỉ 1 lần; false luôn qua', async () => {
      const tenant = user('TENANT');
      const owner = user('LANDLORD');
      const outsider = user('TENANT');
      const c = (await open(tenant, { type: 'TENANT_LANDLORD', participantId: owner.id })).body
        .data;
      const [ts, os, xs] = [connect(tenant.token), connect(owner.token), connect(outsider.token)];
      await Promise.all([connected(ts), connected(os), connected(xs)]);
      const got = {
        tenant: collect(ts, 'typing'),
        owner: collect(os, 'typing'),
        outsider: collect(xs, 'typing'),
      };

      ts.emit('typing', { conversationId: c.id, isTyping: true });
      ts.emit('typing', { conversationId: c.id, isTyping: true }); // trong 1 giây: bị chặn
      xs.emit('typing', { conversationId: c.id, isTyping: true }); // không tham gia: bỏ qua
      xs.emit('typing', { conversationId: 'sai', isTyping: 'x' }); // dữ liệu sai: bỏ qua
      await waitFor(() => got.owner.length > 0, 'chủ trọ nhận typing');
      expect(got.owner[0]).toEqual({ conversationId: c.id, userId: tenant.id, isTyping: true });

      ts.emit('typing', { conversationId: c.id, isTyping: false });
      await waitFor(() => got.owner.length > 1, 'chủ trọ nhận typing=false');
      await quiet();
      expect(got.owner.map((e) => e.isTyping)).toEqual([true, false]);
      expect(got.tenant).toHaveLength(0); // không gửi lại cho người gõ
      expect(got.outsider).toHaveLength(0);
    });

    it('test 10 (v1.5, B2): UUID ngẫu nhiên dồn dập -> tối đa 5 truy vấn; hội thoại thật chỉ tra DB lần đầu', async () => {
      const tenant = user('TENANT');
      const owner = user('LANDLORD');
      const c = (await open(tenant, { type: 'TENANT_LANDLORD', participantId: owner.id })).body
        .data;
      const [ts, os] = [connect(tenant.token), connect(owner.token)];
      await Promise.all([connected(ts), connected(os)]);
      await quiet(); // để truy vấn báo online (`partnersOf`) lúc nối xong trước khi đếm
      const got = collect(os, 'typing');

      const spam = await countQueries(async () => {
        for (let i = 0; i < 20; i++) {
          ts.emit('typing', { conversationId: randomUUID(), isTyping: true });
        }
        await quiet();
      });
      expect(spam.n).toBeLessThanOrEqual(5);

      await new Promise((r) => setTimeout(r, 1000)); // qua cửa sổ 1 giây của lượt tra
      const real = await countQueries(async () => {
        ts.emit('typing', { conversationId: c.id.toUpperCase(), isTyping: true });
        await waitFor(() => got.length > 0, 'chủ trọ nhận typing');
        ts.emit('typing', { conversationId: c.id, isTyping: false });
        await waitFor(() => got.length > 1, 'chủ trọ nhận typing=false');
      });
      expect(real.n).toBe(1); // lần đầu kiểm quyền; lần sau dùng hội thoại đã nhớ
      expect(got).toEqual([
        { conversationId: c.id, userId: tenant.id, isTyping: true },
        { conversationId: c.id, userId: tenant.id, isTyping: false },
      ]);
    });

    it('test 7 (v1.3): đã xem — route 5 đẩy read; danh sách trả lastReadAt, unreadCount', async () => {
      const tenant = user('TENANT');
      const owner = user('LANDLORD');
      const c = (await open(tenant, { type: 'TENANT_LANDLORD', participantId: owner.id })).body
        .data;
      const ts = connect(tenant.token);
      await connected(ts);
      const reads = collect(ts, 'read');

      await send(tenant, c.id, 'tin 1');
      await send(tenant, c.id, 'tin 2');
      const mine = (u: TestUser) =>
        as(u)
          .get('/api/v1/conversations')
          .then((r) => r.body.data.find((x: { id: string }) => x.id === c.id));
      expect((await mine(owner)).unreadCount).toBe(2);
      expect((await mine(tenant)).unreadCount).toBe(0); // tin của mình không tính

      const { n, result: res } = await countQueries(() =>
        as(owner).post(`/api/v1/conversations/${c.id}/read`),
      );
      expect(res.status).toBe(200);
      expect(n).toBe(2);
      expect(res.body.data).toMatchObject({ conversationId: c.id, userId: owner.id });
      await waitFor(() => reads.length > 0, 'người thuê nhận read');
      expect(reads[0]).toMatchObject({ conversationId: c.id, userId: owner.id });

      const after = await mine(tenant);
      const ownerPart = after.participants.find((p: { userId: string }) => p.userId === owner.id);
      expect(ownerPart.lastReadAt).toBe(res.body.data.lastReadAt);
      expect((await mine(owner)).unreadCount).toBe(0);

      // Người ngoài đánh dấu đã đọc -> 403
      expect((await as(user('TENANT')).post(`/api/v1/conversations/${c.id}/read`)).status).toBe(
        403,
      );
    });

    it('test 8 (v1.3): online — tab đầu báo online, tab hai không báo lại, tab cuối đóng báo offline', async () => {
      const tenant = user('TENANT');
      const owner = user('LANDLORD');
      const c = (await open(tenant, { type: 'TENANT_LANDLORD', participantId: owner.id })).body
        .data;
      const os = connect(owner.token);
      await connected(os);
      const presence = collect(os, 'presence');

      const tab1 = connect(tenant.token);
      await connected(tab1);
      await waitFor(() => presence.length > 0, 'chủ trọ thấy người thuê online');
      expect(presence[0]).toMatchObject({ userId: tenant.id, online: true });
      const tab2 = connect(tenant.token);
      await connected(tab2);
      await quiet();
      expect(presence).toHaveLength(1);

      const list = await as(owner).get('/api/v1/conversations');
      const part = list.body.data
        .find((x: { id: string }) => x.id === c.id)
        .participants.find((p: { userId: string }) => p.userId === tenant.id);
      expect(part.online).toBe(true);

      tab1.disconnect();
      await quiet();
      expect(presence).toHaveLength(1); // còn tab2
      tab2.disconnect();
      await waitFor(() => presence.length > 1, 'chủ trọ thấy người thuê offline');
      expect(presence[1]).toMatchObject({ userId: tenant.id, online: false });
      expect(typeof presence[1].lastSeenAt).toBe('string');
    });
  });

  describe('route 2 danh sách', () => {
    it('test 5: sắp theo tin mới nhất; tên từ bản chụp, thiếu -> "Người dùng"; 3 truy vấn', async () => {
      const tenant = user('TENANT');
      const ownerA = user('LANDLORD');
      const ownerB = user('LANDLORD');
      await snapshot(tenant.id, 'Trần Văn Khách', 'TENANT');
      await snapshot(ownerA.id, 'Nguyễn Văn Hùng', 'LANDLORD');
      // Giao lại cùng người: cập nhật, không lỗi
      await snapshot(ownerA.id, 'Nguyễn Văn Hùng', 'LANDLORD');

      const a = (await open(tenant, { type: 'TENANT_LANDLORD', participantId: ownerA.id })).body
        .data;
      const b = (await open(tenant, { type: 'TENANT_LANDLORD', participantId: ownerB.id })).body
        .data;
      const empty = (
        await open(tenant, {
          type: 'TENANT_LANDLORD',
          participantId: ownerB.id,
          listingId: randomUUID(),
        })
      ).body.data;
      await send(tenant, a.id, 'tin cũ');
      await send(tenant, b.id, 'tin mới hơn');

      const { n, result: res } = await countQueries(() => as(tenant).get('/api/v1/conversations'));
      expect(res.status).toBe(200);
      expect(n).toBe(3);
      expect(res.body.data.map((c: { id: string }) => c.id)).toEqual([b.id, a.id, empty.id]);
      expect(res.body.data[0].lastMessagePreview).toBe('tin mới hơn');
      const names = (id: string) =>
        Object.fromEntries(
          res.body.data
            .find((c: { id: string }) => c.id === id)
            .participants.map((p: { userId: string; fullName: string }) => [p.userId, p.fullName]),
        );
      expect(names(a.id)).toEqual({
        [tenant.id]: 'Trần Văn Khách',
        [ownerA.id]: 'Nguyễn Văn Hùng',
      });
      expect(names(b.id)[ownerB.id]).toBe('Người dùng');

      // Người khác không thấy hội thoại của tenant
      const other = await as(user('TENANT')).get('/api/v1/conversations');
      expect(other.body.data).toHaveLength(0);
    });
  });

  describe('kênh SUPPORT', () => {
    it('người dùng mở SUPPORT; mở lại -> cùng hội thoại; admin thấy, đọc, trả lời đầu tiên thành người tham gia', async () => {
      const landlord = user('LANDLORD');
      const admin = user('ADMIN');
      const otherAdmin = user('ADMIN');

      const adminSocket = connect(otherAdmin.token);
      await connected(adminSocket);
      const adminGot = inbox(adminSocket);
      const landlordSocket = connect(landlord.token);
      await connected(landlordSocket);
      const landlordGot = inbox(landlordSocket);

      const first = await open(landlord, { type: 'SUPPORT' });
      expect(first.status).toBe(201);
      const again = await open(landlord, { type: 'SUPPORT' });
      expect(again.status).toBe(200);
      expect(again.body.data.id).toBe(first.body.data.id);
      const c = first.body.data;

      await send(landlord, c.id, 'Tôi cần hỗ trợ rút tiền');
      // Mọi admin đang online nhận tin SUPPORT dù chưa tham gia
      await waitFor(() => adminGot.length > 0, 'admin nhận tin SUPPORT');

      const adminList = await as(admin).get('/api/v1/conversations?pageSize=50');
      expect(adminList.body.data.map((x: { id: string }) => x.id)).toContain(c.id);
      const read = await as(admin).get(`/api/v1/conversations/${c.id}/messages`);
      expect(read.status).toBe(200);

      const { n, result: reply } = await countQueries(() =>
        send(admin, c.id, 'Chúng tôi đang kiểm tra'),
      );
      expect(reply.status).toBe(201);
      expect(n).toBe(5); // +1: thêm admin vào người tham gia (v1.3: + đã đọc của người gửi)
      await waitFor(() => landlordGot.length > 0, 'chủ trọ nhận trả lời');
      const participants = (
        await pg.query(
          `SELECT user_id FROM ${INFRA_TEST_SCHEMA}.conversation_participants WHERE conversation_id = $1`,
          [c.id],
        )
      ).rows.map((r: { user_id: string }) => r.user_id);
      expect(participants.sort()).toEqual([landlord.id, admin.id].sort());

      // Người không phải admin, không tham gia -> 403
      expect((await as(user('TENANT')).get(`/api/v1/conversations/${c.id}/messages`)).status).toBe(
        403,
      );
    });

    it('test 7b (v1.4): admin chưa tham gia mở SUPPORT (route 5) -> thành người tham gia, hết chưa đọc, người dùng nhận read', async () => {
      const landlord = user('LANDLORD');
      const admin = user('ADMIN');
      const c = (await open(landlord, { type: 'SUPPORT' })).body.data;
      await send(landlord, c.id, 'hỏi 1');
      await send(landlord, c.id, 'hỏi 2');
      const ls = connect(landlord.token);
      await connected(ls);
      const reads: Array<Record<string, unknown>> = [];
      ls.on('read', (e: Record<string, unknown>) => reads.push(e));

      const unreadOf = async () =>
        (await as(admin).get('/api/v1/conversations?pageSize=50')).body.data.find(
          (x: { id: string }) => x.id === c.id,
        ).unreadCount;
      expect(await unreadOf()).toBe(2);

      const { n, result: res } = await countQueries(() =>
        as(admin).post(`/api/v1/conversations/${c.id}/read`),
      );
      expect(res.status).toBe(200);
      expect(n).toBe(2);
      expect(res.body.data.lastReadAt).toEqual(expect.any(String));
      expect(await unreadOf()).toBe(0);
      await waitFor(
        () => reads.some((e) => e.userId === admin.id),
        'người dùng nhận read của admin',
      );
      const participants = (
        await pg.query(
          `SELECT user_id FROM ${INFRA_TEST_SCHEMA}.conversation_participants WHERE conversation_id = $1`,
          [c.id],
        )
      ).rows.map((r: { user_id: string }) => r.user_id);
      expect(participants.sort()).toEqual([landlord.id, admin.id].sort());
    });

    it('admin đã tham gia SUPPORT nhận mỗi tin, mỗi "đã xem" đúng MỘT lần (vừa ở user: vừa ở role:ADMIN)', async () => {
      const landlord = user('LANDLORD');
      const admin = user('ADMIN');
      const c = (await open(landlord, { type: 'SUPPORT' })).body.data;
      await send(landlord, c.id, 'cần hỗ trợ');
      await send(admin, c.id, 'chào bạn'); // admin thành người tham gia

      const s = connect(admin.token);
      await connected(s);
      const got = inbox(s);
      const reads: Array<Record<string, unknown>> = [];
      s.on('read', (e: Record<string, unknown>) => reads.push(e));

      const m = (await send(landlord, c.id, 'tin kiểm tra trùng')).body.data;
      await waitFor(() => got.some((x) => x.id === m.id), 'admin nhận tin');
      await as(landlord).post(`/api/v1/conversations/${c.id}/read`);
      await waitFor(() => reads.length > 0, 'admin nhận read');
      await new Promise((r) => setTimeout(r, 300));
      expect(got.filter((x) => x.id === m.id)).toHaveLength(1);
      expect(reads).toHaveLength(1);
    });
  });
});
