import { Not, QueryFailedError } from 'typeorm';
import { ProfileService } from './profile.service';
import { IdentityError } from '../errors/identity.errors';
import { User } from '../entities/user.entity';
import { OutboxService } from '../../messaging/outbox.service';

const ID = '11111111-1111-4111-8111-111111111111';
const ROW = {
  id: ID,
  email: 'an@example.com',
  fullName: 'Trần Thị Bình',
  role: 'TENANT',
  status: 'ACTIVE',
  phone: '0912345678',
  createdAt: new Date('2026-11-20T10:00:00.000Z'),
} as User;

/** `users.manager.transaction(cb)` gọi `cb(tx)`; `tx` giả manager của transaction (queryRunner đang mở). */
function setup(opts: { affected?: number; row?: User | null; outbox?: OutboxService } = {}) {
  const tx = {
    queryRunner: { isTransactionActive: true },
    update: jest.fn().mockResolvedValue({ affected: opts.affected ?? 1 }),
    findOneBy: jest.fn().mockResolvedValue('row' in opts ? opts.row : ROW),
    query: jest.fn().mockResolvedValue([]),
  };
  const manager = { transaction: jest.fn((cb: (m: typeof tx) => unknown) => cb(tx)) };
  const users = { manager };
  return { service: new ProfileService(users as never, opts.outbox), users: tx, manager };
}

const realOutbox = () => new OutboxService({ get: () => 'identity' } as never);

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'khong-loi',
    (e: { code?: string }) => e.code,
  );

describe('ProfileService.update (route 15)', () => {
  it('chỉ ghi trường có mặt; trả UserDto mới', async () => {
    const { service, users } = setup();
    const result = await service.update(ID, { fullName: 'Trần Thị Bình' });

    expect(users.update).toHaveBeenCalledWith(
      User,
      { id: ID, status: Not('DELETED') },
      { fullName: 'Trần Thị Bình' },
    );
    expect(result).toMatchObject({ id: ID, fullName: 'Trần Thị Bình', phone: '0912345678' });
    expect(result).not.toHaveProperty('passwordHash');
  });

  it('phone: null xóa số', async () => {
    const { service, users } = setup({ row: { ...ROW, phone: null } as User });
    const result = await service.update(ID, { phone: null });
    expect(users.update).toHaveBeenCalledWith(
      User,
      { id: ID, status: Not('DELETED') },
      { phone: null },
    );
    expect(result.phone).toBeNull();
  });

  it('vắng mặt thì giữ nguyên: phone không nằm trong UPDATE khi chỉ sửa fullName', async () => {
    const { service, users } = setup();
    await service.update(ID, { fullName: 'An' });
    expect(users.update.mock.calls[0][2]).not.toHaveProperty('phone');
  });

  it('body không có trường nào -> 400 VALIDATION_FAILED, không chạm DB', async () => {
    const { service, users } = setup();
    expect(await codeOf(service.update(ID, {}))).toBe('VALIDATION_FAILED');
    expect(users.update).not.toHaveBeenCalled();
  });

  it('test 23: phone trùng người khác (UQ_users_phone) -> 409 IDENTITY_PHONE_TAKEN', async () => {
    const { service, users } = setup();
    users.update.mockRejectedValueOnce(
      new QueryFailedError(
        'UPDATE',
        [],
        Object.assign(new Error('dup'), { code: '23505', constraint: 'UQ_users_phone' }),
      ),
    );
    expect(await codeOf(service.update(ID, { phone: '0912345678' }))).toBe(
      IdentityError.PHONE_TAKEN,
    );
  });

  it('lỗi DB khác -> ném nguyên', async () => {
    const { service, users } = setup();
    const boom = new QueryFailedError(
      'UPDATE',
      [],
      Object.assign(new Error('x'), { code: '08006' }),
    );
    users.update.mockRejectedValueOnce(boom);
    await expect(service.update(ID, { fullName: 'An' })).rejects.toBe(boom);
  });

  it('token còn hạn nhưng user đã bị xóa (UPDATE 0 dòng) -> 401 AUTH_TOKEN_INVALID, như /me', async () => {
    const { service } = setup({ affected: 0 });
    expect(await codeOf(service.update(ID, { fullName: 'An' }))).toBe('AUTH_TOKEN_INVALID');
  });
});

describe('ProfileService.update: event identity.profile-updated', () => {
  it('đổi fullName -> ghi outbox bằng manager của transaction (không ném "phải gọi trong transaction")', async () => {
    const { service, users, manager } = setup({ outbox: realOutbox() });
    const result = await service.update(ID, { fullName: 'Trần Thị Bình' });

    expect(result.fullName).toBe('Trần Thị Bình');
    expect(manager.transaction).toHaveBeenCalledTimes(1);
    const [sql, params] = users.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('INSERT INTO outbox_events');
    expect(params[1]).toBe('identity.profile-updated');
    expect(JSON.parse(params[2] as string).payload).toEqual({
      userId: ID,
      fullName: 'Trần Thị Bình',
      role: 'TENANT',
    });
  });

  it('chỉ sửa phone -> không phát event', async () => {
    const outbox = realOutbox();
    const add = jest.spyOn(outbox, 'add');
    const { service } = setup({ outbox });
    await service.update(ID, { phone: '0912345678' });
    expect(add).not.toHaveBeenCalled();
  });

  it('ghi outbox lỗi -> ném lỗi ra ngoài transaction (UPDATE rollback cùng)', async () => {
    const outbox = realOutbox();
    const boom = new Error('outbox down');
    jest.spyOn(outbox, 'add').mockRejectedValueOnce(boom);
    const { service } = setup({ outbox });
    await expect(service.update(ID, { fullName: 'An' })).rejects.toBe(boom);
  });
});

describe('ProfileService.update: tài khoản DELETED (v2.9; test 34)', () => {
  it('UPDATE có điều kiện status <> DELETED; 0 dòng (đã xóa) → 401 như user không còn', async () => {
    const { service, users } = setup({ affected: 0 });
    expect(await codeOf(service.update(ID, { fullName: 'X' }))).toBe('AUTH_TOKEN_INVALID');
    expect(users.update.mock.calls[0][1]).toEqual({ id: ID, status: Not('DELETED') });
  });
});
