import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { INFRA_TEST_SCHEMA } from './helpers/infra';

/**
 * Migration v2.0 `1733400000000-listings-listing-type` (`RE.LISTING/API_Spec.md §6.2`, test 34) trên
 * Postgres + PostGIS THẬT: tin có sẵn thành `RENT` giữ cọc; CHECK theo loại; index; `down` xóa tin `SALE`
 * cùng ảnh và khôi phục `NOT NULL`.
 */
const MIGRATIONS_DIR = join(__dirname, '..', 'src', 'database', 'migrations');
const V20 = '1733400000000-listings-listing-type';

function dataSource(migrations: string[]): DataSource {
  return new DataSource({ type: 'postgres', url: process.env.DATABASE_URL, migrations });
}

describe('Migration loại tin (v2.0) với Postgres thật', () => {
  let pg: Client;
  const owner = randomUUID();

  const column = async (name: string) =>
    (
      await pg.query<{ is_nullable: string; column_default: string | null }>(
        `SELECT is_nullable, column_default FROM information_schema.columns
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

  /** Chèn tin (cột `listing_type` chỉ ghi khi `type` có). Trả `id`. */
  async function insert(deposit: number | null, type?: 'RENT' | 'SALE') {
    const res = await pg.query<{ id: string }>(
      `INSERT INTO listings (owner_id, title, property_type, price_vnd, deposit_amount_vnd, area_m2,
                             address, city_id, district_id, location${type ? ', listing_type' : ''})
       VALUES ($1, 'Tin', 'ROOM', 3000000, $2, 20, 'x',
               (SELECT id FROM cities WHERE name = 'Hà Nội'),
               (SELECT d.id FROM districts d JOIN cities c ON c.id = d.city_id
                 WHERE c.name = 'Hà Nội' AND d.name = 'Hai Bà Trưng'),
               ST_SetSRID(ST_MakePoint(105.84, 21.0), 4326)::geography${type ? ', $3' : ''})
       RETURNING id`,
      type ? [owner, deposit, type] : [owner, deposit],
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

  it('Test 34: tin cũ thành RENT giữ cọc; CHECK theo loại; index; down xóa tin SALE và khôi phục NOT NULL', async () => {
    // 1. Mọi migration TRƯỚC v2.0, rồi một tin theo DDL cũ (không có listing_type)
    const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.ts'));
    expect(files).toContain(`${V20}.ts`);
    const pre = dataSource(
      files.filter((f) => f < `${V20}.ts`).map((f) => join(MIGRATIONS_DIR, f)),
    );
    await pre.initialize();
    await pre.runMigrations();
    await pre.destroy();
    expect(await column('listing_type')).toBeUndefined();
    const legacy = await insert(3000000);

    // 2. Chạy v2.0 (chỉ tới v2.0: migration sau nó, như v2.1 số phòng, không thuộc test này)
    const ds = dataSource(
      files.filter((f) => f <= `${V20}.ts`).map((f) => join(MIGRATIONS_DIR, f)),
    );
    await ds.initialize();
    await ds.runMigrations();

    const old = await pg.query(
      `SELECT listing_type, deposit_amount_vnd FROM listings WHERE id = $1`,
      [legacy],
    );
    expect(old.rows[0]).toEqual({ listing_type: 'RENT', deposit_amount_vnd: '3000000' });
    expect(await column('listing_type')).toMatchObject({ is_nullable: 'NO' });
    expect((await column('listing_type')).column_default).toContain('RENT');
    expect((await column('deposit_amount_vnd')).is_nullable).toBe('YES');
    expect(await indexDef('ix_listings_type')).toContain('(listing_type, approval_status, status)');
    expect(await indexDef('ix_listings_type')).toContain('deleted_at IS NULL');

    // CHECK theo loại: SALE có cọc, RENT không cọc, RENT cọc 0, loại lạ → lỗi; SALE không cọc → được
    await expect(insert(1000000, 'SALE')).rejects.toThrow(/CK_listings_deposit_by_type/);
    await expect(insert(null, 'RENT')).rejects.toThrow(/CK_listings_deposit_by_type/);
    await expect(insert(0, 'RENT')).rejects.toThrow(/CK_listings_deposit_by_type/);
    const typeCheck = await pg.query<{ def: string }>(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'CK_listings_listing_type'
          AND connamespace = $1::regnamespace`,
      [INFRA_TEST_SCHEMA],
    );
    expect(typeCheck.rows[0].def).toMatch(/'RENT'.*'SALE'/);
    await expect(insert(null, 'LEASE' as 'SALE')).rejects.toThrow(/check constraint/);
    await expect(insert(null)).rejects.toThrow(/CK_listings_deposit_by_type/); // mặc định RENT
    const saleId = await insert(null, 'SALE');
    await pg.query(`INSERT INTO listing_images (listing_id, object_key) VALUES ($1, $2)`, [
      saleId,
      `listings/${saleId}/${randomUUID()}.png`,
    ]);

    // 3. down: tin SALE và ảnh bị xóa; tin RENT còn; cọc NOT NULL, CHECK > 0 cũ trở lại; cột, index biến mất
    await ds.undoLastMigration();
    expect((await pg.query(`SELECT 1 FROM listings WHERE id = $1`, [saleId])).rowCount).toBe(0);
    expect(
      (await pg.query(`SELECT 1 FROM listing_images WHERE listing_id = $1`, [saleId])).rowCount,
    ).toBe(0);
    expect((await pg.query(`SELECT 1 FROM listings WHERE id = $1`, [legacy])).rowCount).toBe(1);
    expect(await column('listing_type')).toBeUndefined();
    expect((await column('deposit_amount_vnd')).is_nullable).toBe('NO');
    expect(await indexDef('ix_listings_type')).toBeUndefined();
    await expect(insert(0)).rejects.toThrow(/CK_listings_deposit_amount_vnd/);

    // 4. up lại được
    await ds.runMigrations();
    expect(await column('listing_type')).toMatchObject({ is_nullable: 'NO' });
    await ds.destroy();
  });
});
