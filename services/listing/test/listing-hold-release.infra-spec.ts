import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { HoldReleaseJob } from '../src/listing/jobs/hold-release.job';
import type { TestApp } from './helpers/create-test-app';
import { INFRA_TEST_SCHEMA } from './helpers/infra';
import { internalAuth } from './helpers/internal-auth';
import { FixtureListing, insertListing } from './helpers/listing-fixtures';

/**
 * `HoldReleaseJob` nhả tin `HELD` mồ côi (`RE.LISTING/API_Spec.md §2.3, §6.5`, v2.3, C28) với Postgres THẬT
 * (`pnpm infra:up`, rồi `pnpm test:infra`). Test thiết kế 51–54 (`Component_Class_Design.md §3`).
 * Lịch tự chạy tắt (`LISTING_HOLD_RELEASE_INTERVAL_MS=0`, `setup-infra-env.ts`): test gọi `runOnce()`.
 * Khoảng đệm là mặc định 300 giây.
 */
const BUCKET = 'listing-images';
const ENV_NAMES = ['S3_ENDPOINT', 'S3_REGION', 'S3_ACCESS_KEY', 'S3_SECRET_KEY', 'S3_BUCKETS'];
const minutesAgo = (m: number): Date => new Date(Date.now() - m * 60_000);

describe('HoldReleaseJob với hạ tầng thật (C28)', () => {
  let t: TestApp;
  let pg: Client;
  let ds: DataSource;
  let job: HoldReleaseJob;
  const queries: string[] = [];

  const row = async (id: string) =>
    (await pg.query(`SELECT * FROM listings WHERE id = $1`, [id])).rows[0];
  const changeStatus = (id: string, depositId: string, status: string) =>
    t.http().put(`/internal/listings/${id}/status`).set(internalAuth()).send({ depositId, status });
  const hold = (id: string, depositId: string) =>
    t
      .http()
      .post(`/internal/listings/${id}/holds`)
      .set(internalAuth())
      .send({ depositId, heldUntil: new Date(Date.now() + 10 * 60_000).toISOString() });
  /** Tin `HELD` của đơn `depositId` (có thể là đơn rental không biết — mồ côi), hết hạn cách đây `m` phút. */
  const heldExpired = (depositId: string, m: number, over: FixtureListing = {}) =>
    insertListing(pg, {
      status: 'HELD',
      heldByDepositId: depositId,
      heldUntil: minutesAgo(m),
      ...over,
    });
  const indexDef = async () =>
    (
      await pg.query<{ indexdef: string }>(
        `SELECT indexdef FROM pg_indexes WHERE schemaname = $1 AND indexname = 'ix_listings_held_until'`,
        [INFRA_TEST_SCHEMA],
      )
    ).rows[0]?.indexdef;

  async function countQueries(call: () => Promise<unknown>): Promise<number> {
    queries.length = 0;
    await call();
    return queries.filter((q) => !/^(START TRANSACTION|COMMIT|ROLLBACK)/i.test(q)).length;
  }

  beforeAll(async () => {
    pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    await pg.query(`DROP SCHEMA IF EXISTS ${INFRA_TEST_SCHEMA} CASCADE`);
    await pg.query(`CREATE SCHEMA ${INFRA_TEST_SCHEMA}`);
    // Không gọi S3 trong file này: giá trị giả để ListingModule được nạp
    Object.assign(process.env, {
      S3_ENDPOINT: 'http://s3.invalid',
      S3_REGION: 'auto',
      S3_ACCESS_KEY: 'khong-dung',
      S3_SECRET_KEY: 'khong-dung',
      S3_BUCKETS: BUCKET,
    });
    const { createTestApp } = await import('./helpers/create-test-app');
    t = await createTestApp();
    ds = t.app.get(DataSource);
    await ds.runMigrations();
    job = t.app.get(HoldReleaseJob);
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
  });

  it('Test 51: tin HELD mồ côi quá held_until hơn đệm 5 phút → AVAILABLE, xóa held_*, version + 1', async () => {
    const orphanDeposit = randomUUID();
    const id = await heldExpired(orphanDeposit, 10);
    const before = await row(id);

    const result = await job.runOnce();

    expect(result.ids).toContain(id);
    const after = await row(id);
    expect(after).toMatchObject({
      status: 'AVAILABLE',
      held_until: null,
      held_by_deposit_id: null,
      version: before.version + 1,
    });
    expect(new Date(after.updated_at).getTime()).toBeGreaterThan(
      new Date(before.updated_at).getTime(),
    );
  });

  it('Test 52: HELD quá hạn dưới đệm, HELD còn hạn, DEPOSITED, HIDDEN, HELD đã xóa mềm → không đổi', async () => {
    const ids = [
      await heldExpired(randomUUID(), 2), // rental còn đang xử lý đơn có thật
      await insertListing(pg, {
        status: 'HELD',
        heldByDepositId: randomUUID(),
        heldUntil: new Date(Date.now() + 5 * 60_000),
      }),
      await heldExpired(randomUUID(), 30, { status: 'DEPOSITED' }),
      await insertListing(pg, { status: 'HIDDEN' }),
      await heldExpired(randomUUID(), 30, { deletedAt: minutesAgo(1) }),
    ];
    const before = await Promise.all(ids.map(row));

    const result = await job.runOnce();

    for (const [i, id] of ids.entries()) {
      expect(result.ids).not.toContain(id);
      const after = await row(id);
      expect(after.status).toBe(before[i].status);
      expect(after.version).toBe(before[i].version);
      expect(after.held_by_deposit_id).toBe(before[i].held_by_deposit_id);
    }
  });

  it('Test 53: sau khi job nhả — rental đẩy AVAILABLE với đơn cũ → 200; đẩy DEPOSITED → 409; đơn mới giữ chỗ được', async () => {
    const oldDeposit = randomUUID();
    const id = await heldExpired(oldDeposit, 10);
    // Trước khi nhả: tin kẹt (C28) — giữ chỗ cho đơn mới vẫn được nhờ A9, nhưng saga của rental không gọi tới
    await job.runOnce();
    expect((await row(id)).status).toBe('AVAILABLE');

    const again = await changeStatus(id, oldDeposit, 'AVAILABLE');
    expect(again.status).toBe(200);

    const late = await changeStatus(id, oldDeposit, 'DEPOSITED');
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('LISTING_INVALID_STATUS');

    const newDeposit = randomUUID();
    const res = await hold(id, newDeposit);
    expect(res.status).toBe(200);
    expect(await row(id)).toMatchObject({ status: 'HELD', held_by_deposit_id: newDeposit });
  });

  it('Test 54: 1 truy vấn mỗi lượt; index ix_listings_held_until có điều kiện HELD; down bỏ index, up lại được', async () => {
    expect(await countQueries(() => job.runOnce())).toBe(1);

    const def = await indexDef();
    expect(def).toContain('(held_until)');
    expect(def).toContain("status)::text = 'HELD'");
    expect(def).toContain('deleted_at IS NULL');

    await ds.undoLastMigration();
    expect(await indexDef()).toBeUndefined();
    await ds.runMigrations();
    expect(await indexDef()).toBeDefined();
  });
});
