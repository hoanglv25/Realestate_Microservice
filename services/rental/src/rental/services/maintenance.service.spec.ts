import { ErrorCode } from '../../common/errors/error-codes';
import { MaintenanceReport } from '../entities/maintenance-report.entity';
import { MaintenanceRequest } from '../entities/maintenance-request.entity';
import { RentalError } from '../errors/rental.errors';
import { MaintenanceService } from './maintenance.service';

const TENANT = '11111111-1111-4111-8111-111111111111';
const LANDLORD = '22222222-2222-4222-8222-222222222222';
const ADMIN = '33333333-3333-4333-8333-333333333333';
const DEPOSIT = '44444444-4444-4444-8444-444444444444';
const LISTING = '55555555-5555-4555-8555-555555555555';
const REQ_ID = '66666666-6666-4666-8666-666666666666';
const REP_ID = '77777777-7777-4777-8777-777777777777';

const makeReq = (over: Partial<MaintenanceRequest> = {}): MaintenanceRequest => ({
  id: REQ_ID,
  depositId: DEPOSIT,
  listingId: LISTING,
  listingTitle: 'Phòng 30m2 Cầu Giấy',
  tenantId: TENANT,
  landlordId: LANDLORD,
  category: 'WATER',
  description: 'Rò rỉ ống nước nhà vệ sinh',
  status: 'PENDING_LANDLORD',
  previousStatus: null,
  scheduledAt: null,
  landlordNote: null,
  confirmedAt: null,
  completedAt: null,
  rating: null,
  reviewNote: null,
  warnedAt: null,
  createdAt: new Date('2026-12-03T10:00:00Z'),
  updatedAt: new Date('2026-12-03T10:00:00Z'),
  ...over,
});

const makeReport = (over: Partial<MaintenanceReport> = {}): MaintenanceReport => ({
  id: REP_ID,
  requestId: REQ_ID,
  tenantId: TENANT,
  landlordId: LANDLORD,
  reason: 'Chủ trọ không cho thợ sửa',
  status: 'OPEN',
  penaltyAction: 'NONE',
  adminNote: null,
  handledBy: null,
  handledAt: null,
  evidenceKeys: [],
  createdAt: new Date('2026-12-03T12:00:00Z'),
  ...over,
});

function setup() {
  const requests = {
    findAndCount: jest.fn(),
    find: jest.fn().mockResolvedValue([]),
    findOneBy: jest.fn(),
  };
  const reports = { findAndCount: jest.fn(), find: jest.fn().mockResolvedValue([]) };
  const deposits = { findOneBy: jest.fn() };
  const outbox = { add: jest.fn().mockResolvedValue({}) };
  const cls = { get: jest.fn().mockReturnValue('corr-1') };
  const evidence = {
    store: jest.fn().mockResolvedValue(['maintenance-evidence/r/a.jpg']),
    urls: jest.fn(async (keys: string[]) => keys.map((k) => `https://s3/${k}`)),
  };
  const listing = { setOwnerRestriction: jest.fn().mockResolvedValue(undefined) };

  const manager = {
    create: jest.fn((_cls: unknown, data: Record<string, unknown>) => ({
      id: REQ_ID,
      createdAt: new Date('2026-12-03T10:00:00Z'),
      updatedAt: new Date('2026-12-03T10:00:00Z'),
      ...data,
    })) as jest.Mock,
    save: jest.fn(async (_cls: unknown, entity: Record<string, unknown>) => entity),
    findOneBy: jest.fn(),
    update: jest.fn().mockResolvedValue({}),
    insert: jest.fn().mockResolvedValue({}),
  };

  const dataSource = {
    transaction: jest.fn(async (cb: (m: unknown) => unknown) => cb(manager)),
    query: jest.fn().mockResolvedValue([{ cnt: '1' }]),
  };

  const service = new MaintenanceService(
    requests as never,
    reports as never,
    deposits as never,
    dataSource as never,
    outbox as never,
    cls as never,
    evidence as never,
    listing as never,
  );

  return { service, requests, reports, deposits, outbox, manager, dataSource, evidence, listing };
}

const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => 'OK',
    (e: { code?: string }) => e.code,
  );

describe('MaintenanceService', () => {
  it('create: từ chối nếu đơn cọc chưa RELEASED / WITHDRAWN', async () => {
    const { service, deposits } = setup();
    deposits.findOneBy.mockResolvedValue({
      id: DEPOSIT,
      tenantId: TENANT,
      ownerId: LANDLORD,
      listingId: LISTING,
      listingTitle: 'Phòng A',
      status: 'PAID',
    });

    await expect(
      codeOf(
        service.create(TENANT, { depositId: DEPOSIT, category: 'WATER', description: 'Hỏng vòi' }),
      ),
    ).resolves.toBe(RentalError.MAINTENANCE_DEPOSIT_NOT_RENTED);
  });

  it.each([
    ['đã yêu cầu trả phòng', { moveOutRequestedAt: new Date() }],
    ['đã trả phòng', { moveOutRequestedAt: new Date(), movedOutAt: new Date() }],
  ])('create: từ chối khi %s (trả phòng v1.4)', async (_label, moveOut) => {
    const { service, deposits } = setup();
    deposits.findOneBy.mockResolvedValue({
      id: DEPOSIT,
      tenantId: TENANT,
      ownerId: LANDLORD,
      listingId: LISTING,
      listingTitle: 'Phòng A',
      status: 'RELEASED',
      ...moveOut,
    });

    await expect(
      codeOf(
        service.create(TENANT, { depositId: DEPOSIT, category: 'WATER', description: 'Hỏng vòi' }),
      ),
    ).resolves.toBe(RentalError.MAINTENANCE_DEPOSIT_NOT_RENTED);
  });

  it('create: tạo PENDING_LANDLORD và phát sự kiện rental.maintenance-created', async () => {
    const { service, deposits, outbox } = setup();
    deposits.findOneBy.mockResolvedValue({
      id: DEPOSIT,
      tenantId: TENANT,
      ownerId: LANDLORD,
      listingId: LISTING,
      listingTitle: 'Phòng 30m2 Cầu Giấy',
      status: 'RELEASED',
    });

    const dto = await service.create(TENANT, {
      depositId: DEPOSIT,
      category: 'ELECTRIC',
      description: 'Hỏng công tắc đèn',
    });

    expect(dto.status).toBe('PENDING_LANDLORD');
    expect(outbox.add).toHaveBeenCalledWith(
      expect.anything(),
      'rental.maintenance-created',
      expect.objectContaining({ category: 'ELECTRIC', ownerId: LANDLORD, tenantId: TENANT }),
    );
  });

  it('confirm: chủ trọ xác nhận → chuyển WAITING_REPAIR và phát rental.maintenance-confirmed', async () => {
    const { service, manager, outbox } = setup();
    manager.findOneBy.mockResolvedValue(makeReq({ status: 'PENDING_LANDLORD' }));

    const dto = await service.confirm(LANDLORD, REQ_ID, {
      scheduledAt: '2026-12-04T09:00:00Z',
      note: 'Thợ đến sáng mai',
    });

    expect(dto.status).toBe('WAITING_REPAIR');
    expect(dto.landlordNote).toBe('Thợ đến sáng mai');
    expect(outbox.add).toHaveBeenCalledWith(
      expect.anything(),
      'rental.maintenance-confirmed',
      expect.objectContaining({ requestId: REQ_ID, tenantId: TENANT, ownerId: LANDLORD }),
    );
  });

  it('complete: người thuê xác nhận đã được sửa từ WAITING_REPAIR → COMPLETED', async () => {
    const { service, manager, outbox } = setup();
    manager.findOneBy.mockResolvedValue(makeReq({ status: 'WAITING_REPAIR' }));

    const dto = await service.complete(TENANT, REQ_ID, { rating: 5, reviewNote: 'Sửa nhanh' });

    expect(dto.status).toBe('COMPLETED');
    expect(dto.rating).toBe(5);
    expect(dto.reviewNote).toBe('Sửa nhanh');
    expect(outbox.add).toHaveBeenCalledWith(
      expect.anything(),
      'rental.maintenance-completed',
      expect.objectContaining({ requestId: REQ_ID, ownerId: LANDLORD, tenantId: TENANT }),
    );
  });

  const FILE = { buffer: Buffer.from([0xff, 0xd8, 0xff, 0x00]), mimetype: 'image/jpeg', size: 4 };

  it('report: lưu ảnh bằng chứng, giữ previousStatus, trả evidenceUrls và phát rental.maintenance-reported', async () => {
    const { service, manager, requests, outbox, evidence } = setup();
    const req = makeReq({ status: 'WAITING_REPAIR' });
    requests.findOneBy.mockResolvedValue(makeReq({ status: 'WAITING_REPAIR' }));
    manager.findOneBy.mockResolvedValue(req);
    manager.create.mockImplementation((_c: unknown, data: Record<string, unknown>) => ({
      ...makeReport(),
      ...data,
    }));

    const dto = await service.report(TENANT, REQ_ID, { reason: 'Hẹn 3 lần không sửa' }, [FILE]);

    expect(evidence.store).toHaveBeenCalledWith(REQ_ID, [FILE]);
    expect(manager.create).toHaveBeenCalledWith(
      MaintenanceReport,
      expect.objectContaining({ evidenceKeys: ['maintenance-evidence/r/a.jpg'] }),
    );
    expect(dto.status).toBe('REPORTED');
    expect(req.previousStatus).toBe('WAITING_REPAIR');
    expect(dto.latestReport?.status).toBe('OPEN');
    expect(dto.latestReport?.evidenceUrls).toEqual(['https://s3/maintenance-evidence/r/a.jpg']);
    expect(outbox.add).toHaveBeenCalledWith(
      expect.anything(),
      'rental.maintenance-reported',
      expect.objectContaining({ requestId: REQ_ID, reportId: REP_ID }),
    );
  });

  it('report: kiểm quyền và trạng thái TRƯỚC khi tải ảnh lên S3', async () => {
    const { service, requests, evidence } = setup();
    requests.findOneBy.mockResolvedValue(makeReq({ status: 'COMPLETED' }));

    await expect(codeOf(service.report(TENANT, REQ_ID, { reason: 'abcde' }, [FILE]))).resolves.toBe(
      RentalError.INVALID_TRANSITION,
    );
    requests.findOneBy.mockResolvedValue(makeReq({ tenantId: LANDLORD }));
    await expect(codeOf(service.report(TENANT, REQ_ID, { reason: 'abcde' }, [FILE]))).resolves.toBe(
      ErrorCode.FORBIDDEN,
    );
    expect(evidence.store).not.toHaveBeenCalled();
  });

  it('resolveReportAdmin: DISMISS khôi phục trạng thái trước, không đụng cờ chặn', async () => {
    const { service, manager, listing } = setup();
    const req = makeReq({ status: 'REPORTED', previousStatus: 'WAITING_REPAIR' });
    manager.findOneBy
      .mockResolvedValueOnce(makeReport({ status: 'OPEN' }))
      .mockResolvedValueOnce(req);

    const res = await service.resolveReportAdmin(ADMIN, REP_ID, {
      decision: 'DISMISS',
      adminNote: 'Chủ trọ đã đặt lịch hợp lệ',
    });

    expect(res.status).toBe('DISMISSED');
    expect(res.penaltyAction).toBe('NONE');
    expect(req.status).toBe('WAITING_REPAIR');
    expect(req.warnedAt).toBeNull();
    expect(listing.setOwnerRestriction).not.toHaveBeenCalled();
  });

  it('resolveReportAdmin: WARNING đưa yêu cầu về WAITING_REPAIR + warnedAt, audit log, bật cờ chặn ở listing', async () => {
    const { service, manager, outbox, requests, listing } = setup();
    const req = makeReq({ status: 'REPORTED', previousStatus: 'PENDING_LANDLORD' });
    manager.findOneBy
      .mockResolvedValueOnce(makeReport({ status: 'OPEN' }))
      .mockResolvedValueOnce(req);
    requests.find.mockResolvedValue([{ id: REQ_ID }]);

    const res = await service.resolveReportAdmin(ADMIN, REP_ID, {
      decision: 'WARNING',
      adminNote: 'Cảnh cáo chính thức',
    });

    expect(res.status).toBe('RESOLVED');
    expect(res.penaltyAction).toBe('WARNING');
    expect(req.status).toBe('WAITING_REPAIR');
    expect(req.warnedAt).toBeInstanceOf(Date);
    expect(manager.save).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'MAINTENANCE_WARNING' }),
    );
    expect(outbox.add).toHaveBeenCalledWith(
      expect.anything(),
      'rental.maintenance-resolved',
      expect.objectContaining({ penaltyAction: 'WARNING', reportId: REP_ID }),
    );
    expect(listing.setOwnerRestriction).toHaveBeenCalledWith(LANDLORD, true);
  });

  it('complete: yêu cầu đã bị cảnh cáo hoàn tất → hết yêu cầu bị cảnh cáo thì gỡ cờ chặn', async () => {
    const { service, manager, requests, listing } = setup();
    manager.findOneBy.mockResolvedValue(
      makeReq({ status: 'WAITING_REPAIR', warnedAt: new Date() }),
    );
    requests.find.mockResolvedValue([]);

    const dto = await service.complete(TENANT, REQ_ID, {});

    expect(dto.status).toBe('COMPLETED');
    expect(listing.setOwnerRestriction).toHaveBeenCalledWith(LANDLORD, false);
  });

  it('complete: yêu cầu chưa từng bị cảnh cáo → không gọi listing', async () => {
    const { service, manager, listing } = setup();
    manager.findOneBy.mockResolvedValue(makeReq({ status: 'WAITING_REPAIR' }));

    await service.complete(TENANT, REQ_ID, {});

    expect(listing.setOwnerRestriction).not.toHaveBeenCalled();
  });

  it('đồng bộ cờ chặn lỗi (listing dừng) → không làm hỏng thao tác chính', async () => {
    const { service, manager, requests, listing } = setup();
    manager.findOneBy.mockResolvedValue(
      makeReq({ status: 'WAITING_REPAIR', warnedAt: new Date() }),
    );
    requests.find.mockResolvedValue([]);
    listing.setOwnerRestriction.mockRejectedValue(new Error('listing down'));

    await expect(service.complete(TENANT, REQ_ID, {})).resolves.toMatchObject({
      status: 'COMPLETED',
    });
  });

  it('restrictionOf: còn yêu cầu bị cảnh cáo chưa xong → blocked + danh sách id', async () => {
    const { service, requests } = setup();
    requests.find.mockResolvedValue([{ id: REQ_ID }]);
    await expect(service.restrictionOf(LANDLORD)).resolves.toEqual({
      blocked: true,
      requestIds: [REQ_ID],
    });

    requests.find.mockResolvedValue([]);
    await expect(service.restrictionOf(LANDLORD)).resolves.toEqual({
      blocked: false,
      requestIds: [],
    });
  });
});
