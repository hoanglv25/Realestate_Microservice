import { ListingError } from '../errors/listing.errors';
import { OwnerRestrictionService } from './owner-restriction.service';

const OWNER = '22222222-2222-4222-8222-222222222222';

const setup = (rows: unknown[] = []) => {
  const dataSource = { query: jest.fn().mockResolvedValue(rows) };
  return { service: new OwnerRestrictionService(dataSource as never), dataSource };
};

describe('OwnerRestrictionService', () => {
  it('set: ghi đè cờ bằng upsert (idempotent), trả trạng thái mới', async () => {
    const { service, dataSource } = setup();
    await expect(service.set(OWNER, true)).resolves.toEqual({
      ownerId: OWNER,
      maintenanceBlocked: true,
    });
    const [sql, params] = dataSource.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(/INSERT INTO owner_restrictions/);
    expect(sql).toMatch(/ON CONFLICT \(owner_id\) DO UPDATE/);
    expect(params).toEqual([OWNER, true]);
  });

  it('assertCanPost: đang bị chặn → 403 LISTING_OWNER_RESTRICTED', async () => {
    const { service } = setup([{ maintenance_blocked: true }]);
    await expect(service.assertCanPost(OWNER)).rejects.toMatchObject({
      code: ListingError.OWNER_RESTRICTED,
      status: 403,
    });
  });

  it('assertCanPost: chưa có dòng hoặc đã gỡ chặn → cho qua', async () => {
    await expect(setup([]).service.assertCanPost(OWNER)).resolves.toBeUndefined();
    await expect(
      setup([{ maintenance_blocked: false }]).service.assertCanPost(OWNER),
    ).resolves.toBeUndefined();
  });
});
