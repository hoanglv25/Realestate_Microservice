import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { INFRA_TEST_SCHEMA } from './helpers/infra';

/**
 * Migration v2.2 `1733600000000-listings-deposit-ten-percent` (`RE.LISTING/API_Spec.md §6.4`, test 46) trên
 * Postgres + PostGIS THẬT: tính lại cọc mọi tin `RENT` (kể cả xóa mềm), `SALE` giữ `NULL`, `updated_at`
 * không đổi; có tin `RENT` < 500.000 đ thì lỗi và dữ liệu không đổi; CHECK giá tối thiểu; `down` bỏ CHECK.
 */
const MIGRATIONS_DIR = join(__dirname, '..', 'src', 'database', 'migrations');
const V22 = '1733600000000-listings-deposit-ten-percent';

function dataSource(migrations: string[]): DataSource {
  return new DataSource({ type: 'postgres', url: process.env.DATABASE_URL, migrations });
}

describe('Migration tiền cọc tự tính (v2.2) với Postgres thật', () => {
  let pg: Client;
  const owner = randomUUID();
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.ts'));
  const upTo = (inclusive: boolean) =>
    dataSource(
      files
        .filter((f) => (inclusive ? f <= `${V22}.ts` : f < `${V22}.ts`))
        .map((f) => join(MIGRATIONS_DIR, f)),
    );

  /** Chèn tin theo DDL trước v2.2 (cọc ghi tùy ý). Trả `id`. */
  async function insert(o: {
    type?: 'RENT' | 'SALE';
    price: number;
    deposit: number | null;
    deleted?: boolean;
  }) {
    const res = await pg.query<{ id: string }>(
      `INSERT INTO listings (owner_id, title, property_type, price_vnd, deposit_amount_vnd, area_m2,
                             address, city_id, district_id, location, listing_type, deleted_at,
                             updated_at)
       VALUES ($1, 'Tin', 'ROOM', $2, $3, 20, 'x',
               (SELECT id FROM cities WHERE name = 'Hà Nội'),
               (SELECT d.id FROM districts d JOIN cities c ON c.id = d.city_id
                 WHERE c.name = 'Hà Nội' AND d.name = 'Hai Bà Trưng'),
               ST_SetSRID(ST_MakePoint(105.84, 21.0), 4326)::geography, $4,
               CASE WHEN $5::boolean THEN now() END, '2026-01-01T00:00:00Z')
       RETURNING id`,
      [owner, o.price, o.deposit, o.type ?? 'RENT', o.deleted ?? false],
    );
    return res.rows[0].id;
  }
  const read = async (id: string) =>
    (
      await pg.query<{ deposit: string | null; updated_at: Date; version: number }>(
        `SELECT deposit_amount_vnd AS deposit, updated_at, version FROM listings WHERE id = $1`,
        [id],
      )
    ).rows[0];
  const hasCheck = async () =>
    (
      await pg.query(
        `SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
          WHERE n.nspname = $1 AND c.conname = 'CK_listings_rent_min_price'`,
        [INFRA_TEST_SCHEMA],
      )
    ).rowCount === 1;

  beforeEach(async () => {
    pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    await pg.query(`DROP SCHEMA IF EXISTS ${INFRA_TEST_SCHEMA} CASCADE`);
    await pg.query(`CREATE SCHEMA ${INFRA_TEST_SCHEMA}`);
    const pre = upTo(false);
    await pre.initialize();
    await pre.runMigrations();
    await pre.destroy();
  });

  afterEach(async () => {
    await pg?.query(`DROP SCHEMA IF EXISTS ${INFRA_TEST_SCHEMA} CASCADE`).catch(() => undefined);
    await pg?.end();
  });

  it('Test 46: tính lại cọc tin RENT (kể cả xóa mềm), SALE giữ NULL, updated_at/version giữ; CHECK; down; up lại', async () => {
    expect(files).toContain(`${V22}.ts`);
    const rent = await insert({ price: 3500000, deposit: 3500000 });
    const half = await insert({ price: 2345000, deposit: 1 });
    const deleted = await insert({ price: 4000000, deposit: 9, deleted: true });
    const sale = await insert({ type: 'SALE', price: 1, deposit: null });
    const before = await read(rent);

    const ds = upTo(true);
    await ds.initialize();
    await ds.runMigrations();

    expect((await read(rent)).deposit).toBe('350000');
    expect((await read(half)).deposit).toBe('235000'); // .5 làm tròn lên, khớp depositOf
    expect((await read(deleted)).deposit).toBe('400000');
    expect((await read(sale)).deposit).toBeNull();
    expect((await read(rent)).updated_at).toEqual(before.updated_at);
    expect((await read(rent)).version).toBe(before.version);

    expect(await hasCheck()).toBe(true);
    await expect(insert({ price: 499999, deposit: 50000 })).rejects.toThrow(
      /CK_listings_rent_min_price/,
    );
    await expect(insert({ price: 500000, deposit: 50000 })).resolves.toBeDefined();
    await expect(insert({ type: 'SALE', price: 1, deposit: null })).resolves.toBeDefined();

    // down: bỏ CHECK, cọc không khôi phục
    await ds.undoLastMigration();
    expect(await hasCheck()).toBe(false);
    expect((await read(rent)).deposit).toBe('350000');
    await expect(insert({ price: 499999, deposit: 50000 })).resolves.toBeDefined();
    await pg.query(`DELETE FROM listings WHERE price_vnd = 499999`);

    // up lại được
    await ds.runMigrations();
    expect(await hasCheck()).toBe(true);
    await ds.destroy();
  });

  it('Test 46: có tin RENT < 500.000 đ (kể cả xóa mềm) → migration lỗi, nêu số tin, dữ liệu không đổi', async () => {
    const low = await insert({ price: 499999, deposit: 100000, deleted: true });
    const ok = await insert({ price: 3500000, deposit: 3500000 });
    await insert({ type: 'SALE', price: 1, deposit: null }); // SALE giá thấp không chặn

    const ds = upTo(true);
    await ds.initialize();
    await expect(ds.runMigrations()).rejects.toThrow(/1 tin RENT có giá dưới 500000/);
    await ds.destroy();

    expect((await read(low)).deposit).toBe('100000');
    expect((await read(ok)).deposit).toBe('3500000');
    expect(await hasCheck()).toBe(false);
    const ran = await pg.query(
      `SELECT 1 FROM migrations WHERE name LIKE 'ListingsDepositTenPercent%'`,
    );
    expect(ran.rowCount).toBe(0);
  });
});
