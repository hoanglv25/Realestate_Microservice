import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { INFRA_TEST_SCHEMA } from './helpers/infra';

/**
 * Migration v2.1 `1733500000000-listings-rooms` (`RE.LISTING/API_Spec.md §6.3`, test 39) trên Postgres + PostGIS
 * THẬT: tin có sẵn có số phòng `NULL`; CHECK `0..50`; hai index; `down` bỏ cột và index.
 */
const MIGRATIONS_DIR = join(__dirname, '..', 'src', 'database', 'migrations');
const V21 = '1733500000000-listings-rooms';

function dataSource(migrations: string[]): DataSource {
  return new DataSource({ type: 'postgres', url: process.env.DATABASE_URL, migrations });
}

describe('Migration số phòng (v2.1) với Postgres thật', () => {
  let pg: Client;
  const owner = randomUUID();

  const column = async (name: string) =>
    (
      await pg.query<{ is_nullable: string; data_type: string }>(
        `SELECT is_nullable, data_type FROM information_schema.columns
          WHERE table_schema = $1 AND table_name = 'listings' AND column_name = $2`,
        [INFRA_TEST_SCHEMA, name],
      )
    ).rows[0];
  const indexDef = async (name: string) =>
    (
      await pg.query<{ indexdef: string }>(
        `SELECT indexdef FROM pg_indexes WHERE schemaname = $1 AND indexname = $2`,
        [INFRA_TEST_SCHEMA, name],
      )
    ).rows[0]?.indexdef;

  /** Chèn tin; `rooms` có thì ghi hai cột (chỉ dùng sau v2.1). Trả `id`. */
  async function insert(rooms?: { bedrooms: number | null; bathrooms: number | null }) {
    const res = await pg.query<{ id: string }>(
      `INSERT INTO listings (owner_id, title, property_type, price_vnd, deposit_amount_vnd, area_m2,
                             address, city_id, district_id, location${rooms ? ', bedrooms, bathrooms' : ''})
       VALUES ($1, 'Tin', 'ROOM', 3000000, 3000000, 20, 'x',
               (SELECT id FROM cities WHERE name = 'Hà Nội'),
               (SELECT d.id FROM districts d JOIN cities c ON c.id = d.city_id
                 WHERE c.name = 'Hà Nội' AND d.name = 'Hai Bà Trưng'),
               ST_SetSRID(ST_MakePoint(105.84, 21.0), 4326)::geography${rooms ? ', $2, $3' : ''})
       RETURNING id`,
      rooms ? [owner, rooms.bedrooms, rooms.bathrooms] : [owner],
    );
    return res.rows[0].id;
  }

  beforeAll(async () => {
    pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    await pg.query(`DROP SCHEMA IF EXISTS ${INFRA_TEST_SCHEMA} CASCADE`);
    await pg.query(`CREATE SCHEMA ${INFRA_TEST_SCHEMA}`);
  });

  afterAll(async () => {
    await pg?.query(`DROP SCHEMA IF EXISTS ${INFRA_TEST_SCHEMA} CASCADE`).catch(() => undefined);
    await pg?.end();
  });

  it('Test 39: tin cũ NULL; CHECK 0..50; index; down bỏ cột và index; up lại được', async () => {
    // 1. Mọi migration TRƯỚC v2.1, rồi một tin theo DDL cũ
    const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.ts'));
    expect(files).toContain(`${V21}.ts`);
    const pre = dataSource(
      files.filter((f) => f < `${V21}.ts`).map((f) => join(MIGRATIONS_DIR, f)),
    );
    await pre.initialize();
    await pre.runMigrations();
    await pre.destroy();
    expect(await column('bedrooms')).toBeUndefined();
    const legacy = await insert();

    // 2. Chạy tới v2.1
    const ds = dataSource(
      files.filter((f) => f <= `${V21}.ts`).map((f) => join(MIGRATIONS_DIR, f)),
    );
    await ds.initialize();
    await ds.runMigrations();
    const old = await pg.query(`SELECT bedrooms, bathrooms FROM listings WHERE id = $1`, [legacy]);
    expect(old.rows[0]).toEqual({ bedrooms: null, bathrooms: null });
    for (const name of ['bedrooms', 'bathrooms']) {
      expect(await column(name)).toEqual({ is_nullable: 'YES', data_type: 'smallint' });
      expect(await indexDef(`ix_listings_${name}`)).toContain(`(${name})`);
      expect(await indexDef(`ix_listings_${name}`)).toContain('deleted_at IS NULL');
    }
    await expect(insert({ bedrooms: -1, bathrooms: 1 })).rejects.toThrow(/CK_listings_bedrooms/);
    await expect(insert({ bedrooms: 1, bathrooms: 51 })).rejects.toThrow(/CK_listings_bathrooms/);
    const ok = await insert({ bedrooms: 0, bathrooms: 50 });
    expect(
      (await pg.query(`SELECT bedrooms FROM listings WHERE id = $1`, [ok])).rows[0].bedrooms,
    ).toBe(0);

    // 3. down: hai cột và index biến mất, tin còn
    await ds.undoLastMigration();
    expect(await column('bedrooms')).toBeUndefined();
    expect(await column('bathrooms')).toBeUndefined();
    expect(await indexDef('ix_listings_bedrooms')).toBeUndefined();
    expect((await pg.query(`SELECT 1 FROM listings WHERE id = $1`, [ok])).rowCount).toBe(1);

    // 4. up lại được
    await ds.runMigrations();
    expect(await column('bedrooms')).toMatchObject({ is_nullable: 'YES' });
    await ds.destroy();
  });
});
