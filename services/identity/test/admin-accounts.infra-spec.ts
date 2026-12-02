import Redis from 'ioredis';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { PasswordService } from '../src/identity/services/password.service';
import type { TestApp } from './helpers/create-test-app';
import { INFRA_TEST_SCHEMA, readRootEnv } from './helpers/infra';

/**
 * Quản trị viên tạo, sửa, xóa mềm tài khoản quản trị viên (`RE.IDENTITY` route 17–19, v2.9, C49) với
 * Postgres + Redis THẬT: test 36 (luồng HTTP đầy đủ), 37 (hai quản trị viên xóa lẫn nhau đồng thời),
 * 38 (migration `1732000000003` lên/xuống, số truy vấn).
 */
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const redisPrefix = `identity-test:${randomUUID().slice(0, 8)}:`;
const PASSWORD = 'Mat-khau-du-dai-1';
const ENV_NAMES = [
  'REDIS_URL',
  'REFRESH_TOKEN_REDIS_PREFIX',
  'JWT_PRIVATE_KEY',
  'JWT_PUBLIC_KEY',
  'JWT_ISSUER',
  'OUTBOX_RELAY_ENABLED',
];

describe('Quản lý tài khoản quản trị viên với hạ tầng thật (route 17–19)', () => {
  let t: TestApp;
  let ds: DataSource;
  let pg: Client;
  let redis: Redis;
  let hash: string;
  const queries: string[] = [];

  const admin = { id: '', email: '', token: '' };
  const tenant = { id: '', email: '', token: '' };
  const landlord = { id: '', email: '', token: '' };

  const uniqueEmail = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}@example.com`;
  async function insertUser(role: string, status = 'ACTIVE') {
    const email = uniqueEmail(role.toLowerCase());
    const row = (
      await pg.query(
        `INSERT INTO users (email, password_hash, full_name, role, status, email_verified_at)
         VALUES ($1, $2, $3, $4, $5, now()) RETURNING id`,
        [email, hash, `Người dùng ${role}`, role, status],
      )
    ).rows[0];
    return { id: row.id as string, email, token: '' };
  }
  const login = (email: string, password = PASSWORD) =>
    t.http().post('/api/v1/auth/login').send({ email, password });
  async function tokensOf(email: string, password = PASSWORD) {
    const res = await login(email, password);
    expect(res.status).toBe(200);
    return res.body.data as { accessToken: string; refreshToken: string };
  }
  const as = (token: string) => ({
    post: (path: string, body: object, key?: string) => {
      const r = t.http().post(path).set('Authorization', `Bearer ${token}`);
      return (key ? r.set('Idempotency-Key', key) : r).send(body);
    },
    patch: (path: string, body: object) =>
      t.http().patch(path).set('Authorization', `Bearer ${token}`).send(body),
    delete: (path: string) => t.http().delete(path).set('Authorization', `Bearer ${token}`),
    get: (path: string) => t.http().get(path).set('Authorization', `Bearer ${token}`),
  });
  const row = async (id: string) =>
    (await pg.query(`SELECT * FROM users WHERE id = $1`, [id])).rows[0];
  const newAdminBody = (over: Record<string, unknown> = {}) => ({
    email: uniqueEmail('qt'),
    password: 'Mat-khau-du-12',
    fullName: 'Quản trị mới',
    ...over,
  });
  /** Số câu SQL của MỘT lời gọi (bỏ lệnh điều khiển transaction). */
  async function countQueries(call: () => Promise<unknown>): Promise<number> {
    queries.length = 0;
    await call();
    return queries.filter((q) => !/^(START TRANSACTION|COMMIT|ROLLBACK)/i.test(q)).length;
  }

  beforeAll(async () => {
    const root = readRootEnv();
    pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    await pg.query(`DROP SCHEMA IF EXISTS ${INFRA_TEST_SCHEMA} CASCADE`);
    await pg.query(`CREATE SCHEMA ${INFRA_TEST_SCHEMA}`);
    const redisUrl = `redis://:${encodeURIComponent(root.REDIS_PASSWORD as string)}@localhost:${root.REDIS_PORT ?? '6379'}`;
    redis = new Redis(redisUrl);
    Object.assign(process.env, {
      REDIS_URL: redisUrl,
      REFRESH_TOKEN_REDIS_PREFIX: redisPrefix,
      JWT_PRIVATE_KEY: privateKey,
      JWT_PUBLIC_KEY: publicKey,
      JWT_ISSUER: 'realestate-identity-test',
      OUTBOX_RELAY_ENABLED: 'false',
    });
    const { createTestApp } = await import('./helpers/create-test-app');
    t = await createTestApp();
    ds = t.app.get(DataSource);
    await ds.runMigrations();
    hash = await t.app.get(PasswordService).hash(PASSWORD);

    Object.assign(admin, await insertUser('ADMIN'));
    Object.assign(tenant, await insertUser('TENANT'));
    Object.assign(landlord, await insertUser('LANDLORD'));
    admin.token = (await tokensOf(admin.email)).accessToken;
    tenant.token = (await tokensOf(tenant.email)).accessToken;
    landlord.token = (await tokensOf(landlord.email)).accessToken;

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
    const keys = await redis.keys(`${redisPrefix}*`);
    if (keys.length > 0) await redis.del(...keys);
    await redis.quit();
    await pg?.query(`DROP SCHEMA IF EXISTS ${INFRA_TEST_SCHEMA} CASCADE`).catch(() => undefined);
    await pg?.end();
    for (const name of ENV_NAMES) delete process.env[name];
  });

  describe('Test 36: luồng HTTP tạo, sửa, xóa', () => {
    it('tạo: 201 ADMIN ACTIVE, ghi created_by, đăng nhập được ngay; gọi lại cùng khóa trả lại kết quả cũ', async () => {
      const body = newAdminBody({ phone: '0911111111' });
      const key = randomUUID();
      const res = await as(admin.token).post('/api/v1/admin/users', body, key);
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        email: body.email,
        role: 'ADMIN',
        status: 'ACTIVE',
        phone: '0911111111',
      });
      expect(res.body.data).not.toHaveProperty('passwordHash');
      const created = await row(res.body.data.id);
      expect(created.created_by).toBe(admin.id);
      expect(created.email_verified_at).not.toBeNull();
      expect(created.password_hash).toMatch(/^\$argon2id\$/);
      expect((await login(body.email, body.password)).status).toBe(200);

      const replay = await as(admin.token).post('/api/v1/admin/users', body, key);
      expect(replay.status).toBe(201);
      expect(replay.headers['idempotent-replayed']).toBe('true');
      expect(replay.body.data.id).toBe(res.body.data.id);
      const count = await pg.query(`SELECT count(*)::int AS n FROM users WHERE email = $1`, [
        body.email,
      ]);
      expect(count.rows[0].n).toBe(1);
    });

    it('tạo: thiếu Idempotency-Key 400; gửi role 400; mật khẩu 11 ký tự 400; trùng email 409', async () => {
      const noKey = await as(admin.token).post('/api/v1/admin/users', newAdminBody());
      expect(noKey.status).toBe(400);
      expect(noKey.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

      for (const over of [{ role: 'ADMIN' }, { password: 'x'.repeat(11) }]) {
        const bad = await as(admin.token).post(
          '/api/v1/admin/users',
          newAdminBody(over),
          randomUUID(),
        );
        expect(bad.status).toBe(400);
        expect(bad.body.error.code).toBe('VALIDATION_FAILED');
      }

      const dup = await as(admin.token).post(
        '/api/v1/admin/users',
        newAdminBody({ email: tenant.email.toUpperCase() }),
        randomUUID(),
      );
      expect(dup.status).toBe(409);
      expect(dup.body.error.code).toBe('IDENTITY_EMAIL_TAKEN');
    });

    it('sửa: 200 với ADMIN; 409 IDENTITY_NOT_ADMIN_ACCOUNT với TENANT; 404 với id không có', async () => {
      const created = await as(admin.token).post(
        '/api/v1/admin/users',
        newAdminBody(),
        randomUUID(),
      );
      const id = created.body.data.id as string;
      const ok = await as(admin.token).patch(`/api/v1/admin/users/${id}`, {
        fullName: '  Tên đã sửa ',
        phone: '0922222222',
      });
      expect(ok.status).toBe(200);
      expect(ok.body.data).toMatchObject({ fullName: 'Tên đã sửa', phone: '0922222222' });

      const notAdmin = await as(admin.token).patch(`/api/v1/admin/users/${tenant.id}`, {
        fullName: 'X',
      });
      expect(notAdmin.status).toBe(409);
      expect(notAdmin.body.error.code).toBe('IDENTITY_NOT_ADMIN_ACCOUNT');

      const missing = await as(admin.token).patch(`/api/v1/admin/users/${randomUUID()}`, {
        fullName: 'X',
      });
      expect(missing.status).toBe(404);
    });

    it('xóa: 204; DB DELETED; đăng nhập 403, refresh 401, danh sách không còn; sửa, khóa 404; xóa lại 204; email không dùng lại được', async () => {
      const body = newAdminBody();
      const created = await as(admin.token).post('/api/v1/admin/users', body, randomUUID());
      const id = created.body.data.id as string;
      const session = await tokensOf(body.email, body.password);

      const res = await as(admin.token).delete(`/api/v1/admin/users/${id}`);
      expect(res.status).toBe(204);
      const deleted = await row(id);
      expect(deleted.status).toBe('DELETED');
      expect(deleted.deleted_by).toBe(admin.id);
      expect(deleted.deleted_at).not.toBeNull();

      const relogin = await login(body.email, body.password);
      expect(relogin.status).toBe(403);
      expect(relogin.body.error.code).toBe('IDENTITY_ACCOUNT_DELETED');
      const refresh = await t
        .http()
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: session.refreshToken });
      expect(refresh.status).toBe(401);

      const list = await as(admin.token).get('/api/v1/admin/users?role=ADMIN&pageSize=50');
      expect((list.body.data as Array<{ id: string }>).map((u) => u.id)).not.toContain(id);

      expect(
        (await as(admin.token).patch(`/api/v1/admin/users/${id}`, { fullName: 'X' })).status,
      ).toBe(404);
      expect(
        (await as(admin.token).post(`/api/v1/admin/users/${id}/lock`, { reason: 'x' })).status,
      ).toBe(404);
      expect((await row(id)).status).toBe('DELETED');
      expect((await as(admin.token).delete(`/api/v1/admin/users/${id}`)).status).toBe(204);

      const reuse = await as(admin.token).post(
        '/api/v1/admin/users',
        newAdminBody({ email: body.email }),
        randomUUID(),
      );
      expect(reuse.status).toBe(409);
      expect(reuse.body.error.code).toBe('IDENTITY_EMAIL_TAKEN');
    });

    it('xóa chính mình 409 CANNOT_DELETE_SELF; xóa TENANT 409 NOT_ADMIN_ACCOUNT; id không có 404', async () => {
      const self = await as(admin.token).delete(`/api/v1/admin/users/${admin.id}`);
      expect(self.status).toBe(409);
      expect(self.body.error.code).toBe('IDENTITY_CANNOT_DELETE_SELF');
      const notAdmin = await as(admin.token).delete(`/api/v1/admin/users/${tenant.id}`);
      expect(notAdmin.status).toBe(409);
      expect(notAdmin.body.error.code).toBe('IDENTITY_NOT_ADMIN_ACCOUNT');
      expect((await row(tenant.id)).status).toBe('ACTIVE');
      expect((await as(admin.token).delete(`/api/v1/admin/users/${randomUUID()}`)).status).toBe(
        404,
      );
    });

    it('không token 401; LANDLORD, TENANT 403 FORBIDDEN_ROLE ở cả ba route', async () => {
      expect((await t.http().post('/api/v1/admin/users').send(newAdminBody())).status).toBe(401);
      for (const who of [landlord, tenant]) {
        const calls = [
          as(who.token).post('/api/v1/admin/users', newAdminBody(), randomUUID()),
          as(who.token).patch(`/api/v1/admin/users/${admin.id}`, { fullName: 'X' }),
          as(who.token).delete(`/api/v1/admin/users/${admin.id}`),
        ];
        for (const res of await Promise.all(calls)) {
          expect(res.status).toBe(403);
          expect(res.body.error.code).toBe('FORBIDDEN_ROLE');
        }
      }
      expect((await row(admin.id)).status).toBe('ACTIVE');
    });
  });

  describe('Test 37: hai quản trị viên ACTIVE cuối cùng xóa lẫn nhau cùng lúc', () => {
    it.each([1, 2, 3])(
      'lần %i: đúng một 204, một 409 IDENTITY_LAST_ADMIN; còn đúng một ADMIN ACTIVE',
      async () => {
        const x = await insertUser('ADMIN');
        const y = await insertUser('ADMIN');
        x.token = (await tokensOf(x.email)).accessToken;
        y.token = (await tokensOf(y.email)).accessToken;
        // Chỉ x, y còn ACTIVE (khóa tạm mọi quản trị viên khác bằng SQL)
        await pg.query(
          `UPDATE users SET status = 'LOCKED' WHERE role = 'ADMIN' AND status = 'ACTIVE' AND id NOT IN ($1, $2)`,
          [x.id, y.id],
        );

        const [a, b] = await Promise.all([
          as(x.token).delete(`/api/v1/admin/users/${y.id}`),
          as(y.token).delete(`/api/v1/admin/users/${x.id}`),
        ]);
        expect([a.status, b.status].sort()).toEqual([204, 409]);
        expect([a, b].find((r) => r.status === 409)?.body.error.code).toBe('IDENTITY_LAST_ADMIN');
        const active = await pg.query(
          `SELECT id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'`,
        );
        expect(active.rows).toHaveLength(1);

        // Trả lại trạng thái cho lần sau và các test khác: admin gốc ACTIVE
        await pg.query(`UPDATE users SET status = 'ACTIVE' WHERE id = $1`, [admin.id]);
      },
    );
  });

  describe('Test 38: số truy vấn và migration 1732000000003', () => {
    it('tạo 1, sửa ≤ 3, xóa 3 truy vấn (ghi ≤ 6, non-functional-standards.md §1)', async () => {
      let id = '';
      const create = await countQueries(async () => {
        const res = await as(admin.token).post('/api/v1/admin/users', newAdminBody(), randomUUID());
        id = res.body.data.id;
      });
      const update = await countQueries(() =>
        as(admin.token).patch(`/api/v1/admin/users/${id}`, { fullName: 'Đếm truy vấn' }),
      );
      const remove = await countQueries(() => as(admin.token).delete(`/api/v1/admin/users/${id}`));
      expect({ create, update, remove }).toEqual({ create: 1, update: 3, remove: 3 });
    });

    it('down: DELETED về LOCKED kèm mốc, người xóa; CHECK cũ chặn DELETED; up lại nhận DELETED', async () => {
      const victim = await insertUser('ADMIN');
      expect((await as(admin.token).delete(`/api/v1/admin/users/${victim.id}`)).status).toBe(204);
      const before = await row(victim.id);

      await ds.undoLastMigration();
      const after = await row(victim.id);
      expect(after.status).toBe('LOCKED');
      expect(after.locked_by).toBe(admin.id);
      expect(after.locked_at).toEqual(before.deleted_at);
      expect(after).not.toHaveProperty('deleted_at');
      await expect(
        pg.query(`UPDATE users SET status = 'DELETED' WHERE id = $1`, [victim.id]),
      ).rejects.toThrow(/CK_users_status/);

      await ds.runMigrations();
      await pg.query(`UPDATE users SET status = 'DELETED' WHERE id = $1`, [victim.id]);
      expect((await row(victim.id)).status).toBe('DELETED');
    });
  });
});
