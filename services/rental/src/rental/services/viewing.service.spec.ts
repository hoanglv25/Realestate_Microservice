import { QueryFailedError } from 'typeorm';
import { AppException } from '../../common/errors/app.exception';
import { RentalError } from '../errors/rental.errors';
import type { Viewing } from '../entities/viewing.entity';
import { ViewingService } from './viewing.service';

const TENANT = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const LISTING = '33333333-3333-4333-8333-333333333333';
const VIEWING = '44444444-4444-4444-8444-444444444444';
const SNAPSHOT = {
  id: LISTING,
  ownerId: OWNER,
  title: 'Phòng 25m2',
  depositAmountVnd: 3_000_000,
  status: 'AVAILABLE',
  approvalStatus: 'APPROVED',
};
const row = (over: Partial<Record<string, unknown>> = {}) => ({
  id: VIEWING,
  listing_id: LISTING,
  tenant_id: TENANT,
  owner_id: OWNER,
  listing_title: 'Phòng 25m2',
  status: 'REQUESTED',
  cancel_reason: null,
  note: null,
  created_at: new Date('2026-11-21T08:00:00Z'),
  ...over,
});

function setup() {
  const outbox = { add: jest.fn().mockResolvedValue({}) };
  const manager = {
    query: jest.fn(),
    findOneBy: jest.fn(),
  };
  const dataSource = { transaction: jest.fn(async (cb: (m: unknown) => unknown) => cb(manager)) };
  const listing = { getSnapshot: jest.fn().mockResolvedValue(SNAPSHOT) };
  const viewings = { findAndCount: jest.fn().mockResolvedValue([[], 0]) };
  const service = new ViewingService(
    dataSource as never,
    viewings as never,
    listing as never,
    outbox as never,
  );
  return { service, outbox, manager, listing, viewings };
}

const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => 'khong-loi',
    (e: { code?: string }) => e.code,
  );

describe('ViewingService.request (route 1)', () => {
  it('tạo REQUESTED với bản chụp chủ tin, tiêu đề; ghi rental.viewing-requested cùng transaction', async () => {
    const { service, manager, outbox } = setup();
    manager.query.mockResolvedValueOnce([row({ note: 'cuối tuần' })]);
    const v = await service.request(TENANT, { listingId: LISTING, note: 'cuối tuần' });

    const [sql, params] = manager.query.mock.calls[0];
    expect(sql).toMatch(/INSERT INTO viewings/);
    expect(params).toEqual([LISTING, TENANT, OWNER, 'Phòng 25m2', 'cuối tuần']);
    expect(outbox.add).toHaveBeenCalledWith(manager, 'rental.viewing-requested', {
      viewingId: VIEWING,
      listingId: LISTING,
      tenantId: TENANT,
      ownerId: OWNER,
    });
    expect(v).toMatchObject({ id: VIEWING, status: 'REQUESTED', note: 'cuối tuần' });
  });

  it('test 1: tin chưa duyệt -> 404 LISTING_NOT_FOUND; listing 404 chuyển nguyên', async () => {
    const { service, listing, manager } = setup();
    listing.getSnapshot.mockResolvedValueOnce({ ...SNAPSHOT, approvalStatus: 'PENDING_REVIEW' });
    expect(await codeOf(service.request(TENANT, { listingId: LISTING }))).toBe(
      RentalError.LISTING_NOT_FOUND,
    );
    listing.getSnapshot.mockRejectedValueOnce(new AppException('LISTING_NOT_FOUND', 'x', 404));
    expect(await codeOf(service.request(TENANT, { listingId: LISTING }))).toBe('LISTING_NOT_FOUND');
    expect(manager.query).not.toHaveBeenCalled();
  });

  it('chủ tin tự đặt -> 403 RENTAL_VIEWING_OWN_LISTING', async () => {
    const { service } = setup();
    expect(await codeOf(service.request(OWNER, { listingId: LISTING }))).toBe(
      RentalError.VIEWING_OWN_LISTING,
    );
  });

  it('test 2: trùng ux_viewings_open_per_tenant -> 409 RENTAL_VIEWING_DUPLICATE, không ghi outbox', async () => {
    const { service, manager, outbox } = setup();
    manager.query.mockRejectedValueOnce(
      new QueryFailedError(
        'INSERT',
        [],
        Object.assign(new Error('dup'), {
          code: '23505',
          constraint: 'ux_viewings_open_per_tenant',
        }),
      ),
    );
    expect(await codeOf(service.request(TENANT, { listingId: LISTING }))).toBe(
      RentalError.VIEWING_DUPLICATE,
    );
    expect(outbox.add).not.toHaveBeenCalled();
  });
});

describe('ViewingService: chuyển trạng thái (respond & cancel)', () => {
  it('respond ACCEPT: REQUESTED -> CONFIRMED theo owner_id; event viewing-responded ACCEPTED', async () => {
    const { service, manager, outbox } = setup();
    manager.query.mockResolvedValueOnce([[row({ status: 'CONFIRMED', response_note: 'Ok' })], 1]);
    const v = await service.respond(OWNER, VIEWING, { decision: 'ACCEPT', note: 'Ok' });

    const [sql, params] = manager.query.mock.calls[0];
    expect(sql).toMatch(/status = 'CONFIRMED'/);
    expect(sql).toMatch(/status = 'REQUESTED'/);
    expect(sql).toMatch(/owner_id = \$2/);
    expect(params).toEqual([VIEWING, OWNER, 'Ok']);
    expect(outbox.add).toHaveBeenCalledWith(manager, 'rental.viewing-responded', {
      viewingId: VIEWING,
      listingId: LISTING,
      tenantId: TENANT,
      ownerId: OWNER,
      decision: 'ACCEPTED',
    });
    expect(v.status).toBe('CONFIRMED');
  });

  it('respond DECLINE: REQUESTED -> DECLINED kèm response_note; event viewing-responded DECLINED', async () => {
    const { service, manager, outbox } = setup();
    manager.query.mockResolvedValueOnce([
      [row({ status: 'DECLINED', response_note: 'Phòng đang bảo trì' })],
      1,
    ]);
    const v = await service.respond(OWNER, VIEWING, {
      decision: 'DECLINE',
      note: 'Phòng đang bảo trì',
    });

    const [sql, params] = manager.query.mock.calls[0];
    expect(sql).toMatch(/status = 'DECLINED'/);
    expect(sql).toMatch(/status = 'REQUESTED'/);
    expect(params).toEqual([VIEWING, OWNER, 'Phòng đang bảo trì']);
    expect(outbox.add).toHaveBeenCalledWith(manager, 'rental.viewing-responded', {
      viewingId: VIEWING,
      listingId: LISTING,
      tenantId: TENANT,
      ownerId: OWNER,
      decision: 'DECLINED',
      reason: 'Phòng đang bảo trì',
    });
    expect(v.status).toBe('DECLINED');
    expect(v.responseNote).toBe('Phòng đang bảo trì');
  });

  it('cancelByTenant: REQUESTED -> CANCELLED ngay lập tức', async () => {
    const { service, manager, outbox } = setup();
    manager.query.mockResolvedValueOnce([
      [row({ status: 'CANCELLED', cancel_reason: 'TENANT' })],
      1,
    ]);
    const v = await service.cancelByTenant(TENANT, VIEWING);
    expect(v.status).toBe('CANCELLED');
    expect(manager.query.mock.calls[0][0]).toMatch(/cancel_reason = 'TENANT'/);
    expect(outbox.add).toHaveBeenCalledWith(
      manager,
      'rental.viewing-cancelled',
      expect.objectContaining({ reason: 'TENANT' }),
    );
  });

  it('cancelByTenant: CONFIRMED -> CANCEL_REQUESTED chờ chủ trọ xác nhận hủy', async () => {
    const { service, manager, outbox } = setup();
    manager.query
      .mockResolvedValueOnce([[], 0])
      .mockResolvedValueOnce([[row({ status: 'CANCEL_REQUESTED' })], 1]);
    const v = await service.cancelByTenant(TENANT, VIEWING);
    expect(v.status).toBe('CANCEL_REQUESTED');
    expect(outbox.add).toHaveBeenCalledWith(
      manager,
      'rental.viewing-cancel-requested',
      expect.objectContaining({ viewingId: VIEWING, ownerId: OWNER }),
    );
  });

  it('respond APPROVE_CANCEL: CANCEL_REQUESTED -> CANCELLED', async () => {
    const { service, manager, outbox } = setup();
    manager.query.mockResolvedValueOnce([
      [row({ status: 'CANCELLED', cancel_reason: 'TENANT' })],
      1,
    ]);
    const v = await service.respond(OWNER, VIEWING, { decision: 'APPROVE_CANCEL' });
    expect(v.status).toBe('CANCELLED');
    expect(outbox.add).toHaveBeenCalledWith(
      manager,
      'rental.viewing-responded',
      expect.objectContaining({ decision: 'CANCEL_APPROVED' }),
    );
  });

  it.each([
    ['không có -> 404', null, RentalError.VIEWING_NOT_FOUND],
    [
      'không phải người liên quan -> 403',
      { ownerId: 'khac', tenantId: 'khac', status: 'REQUESTED' },
      'FORBIDDEN',
    ],
    [
      'đã CANCELLED -> 409',
      { ownerId: OWNER, tenantId: TENANT, status: 'CANCELLED' },
      RentalError.INVALID_TRANSITION,
    ],
  ])('UPDATE 0 dòng, đọc lại: %s', async (_, found, code) => {
    const { service, manager, outbox } = setup();
    manager.query.mockResolvedValueOnce([[], 0]).mockResolvedValueOnce([[], 0]);
    manager.findOneBy.mockResolvedValueOnce(found as Viewing | null);
    expect(await codeOf(service.cancelByTenant(TENANT, VIEWING))).toBe(code);
    expect(outbox.add).not.toHaveBeenCalled();
  });

  it('route respond người khác (không phải chủ tin) -> 403 dù đúng là người thuê', async () => {
    const { service, manager } = setup();
    manager.query.mockResolvedValueOnce([[], 0]);
    manager.findOneBy.mockResolvedValueOnce({
      ownerId: OWNER,
      tenantId: TENANT,
      status: 'REQUESTED',
    });
    expect(await codeOf(service.decline(TENANT, VIEWING))).toBe('FORBIDDEN');
  });
});

describe('ViewingService.cancelOthersOnDeposit (payment.deposited)', () => {
  it('hủy các lịch đang mở của NGƯỜI KHÁC trên tin, mỗi dòng một event LISTING_DEPOSITED, cùng manager', async () => {
    const { service, outbox } = setup();
    const m = {
      query: jest
        .fn()
        .mockResolvedValue([
          [row({ id: 'v1', tenant_id: 'A' }), row({ id: 'v2', tenant_id: 'B' })],
          2,
        ]),
    };
    const n = await service.cancelOthersOnDeposit(m as never, LISTING, TENANT);

    expect(n).toBe(2);
    const [sql, params] = m.query.mock.calls[0];
    expect(sql).toMatch(/cancel_reason = 'LISTING_DEPOSITED'/);
    expect(sql).toMatch(
      /status IN \('REQUESTED','CONFIRMED','CANCEL_REQUESTED'\) AND tenant_id <> \$2/,
    );
    expect(params).toEqual([LISTING, TENANT]);
    expect(outbox.add).toHaveBeenCalledTimes(2);
    expect(outbox.add).toHaveBeenCalledWith(m, 'rental.viewing-cancelled', {
      viewingId: 'v1',
      listingId: LISTING,
      tenantId: 'A',
      ownerId: OWNER,
      reason: 'LISTING_DEPOSITED',
    });
  });
});

describe('ViewingService.findMine (route 4)', () => {
  it('người thuê: lọc theo tenant_id; chủ trọ: theo owner_id; kèm listingId, status', async () => {
    const { service, viewings } = setup();
    const page = { page: 1, pageSize: 20, skip: 0, listingId: LISTING, status: 'REQUESTED' };
    await service.findMine({ sub: TENANT, roles: ['TENANT'] }, page as never);
    expect(viewings.findAndCount.mock.calls[0][0].where).toEqual({
      tenantId: TENANT,
      listingId: LISTING,
      status: 'REQUESTED',
    });
    await service.findMine({ sub: OWNER, roles: ['LANDLORD'] }, {
      ...page,
      listingId: undefined,
      status: undefined,
    } as never);
    expect(viewings.findAndCount.mock.calls[1][0].where).toEqual({ ownerId: OWNER });
  });
});
