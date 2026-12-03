import { In, Not } from 'typeorm';
import { UserAdminService } from './user-admin.service';
import { IdentityError } from '../errors/identity.errors';
import type { User } from '../entities/user.entity';

const ROOT_ADMIN = '99999999-9999-4999-8999-999999999999';
const SUPER_ADMIN = '88888888-8888-4888-8888-888888888888';
const NORMAL_ADMIN = '77777777-7777-4777-8777-777777777777';
const TARGET = '11111111-1111-4111-8111-111111111111';

const makeUser = (over: Partial<User> = {}): User =>
  ({
    id: TARGET,
    email: 'an@example.com',
    fullName: 'An',
    role: 'TENANT',
    status: 'LOCKED',
    phone: null,
    isSuperAdmin: false,
    createdBy: null,
    createdAt: new Date('2026-11-20T10:00:00.000Z'),
    ...over,
  }) as User;

const ROOT_ROW = makeUser({
  id: ROOT_ADMIN,
  role: 'ADMIN',
  status: 'ACTIVE',
  isSuperAdmin: true,
  createdBy: null,
});
const SUPER_ROW = makeUser({
  id: SUPER_ADMIN,
  role: 'ADMIN',
  status: 'ACTIVE',
  isSuperAdmin: true,
  createdBy: ROOT_ADMIN,
});
const NORMAL_ROW = makeUser({
  id: NORMAL_ADMIN,
  role: 'ADMIN',
  status: 'ACTIVE',
  isSuperAdmin: false,
  createdBy: ROOT_ADMIN,
});
const CHILD_ADMIN_ROW = makeUser({
  id: TARGET,
  role: 'ADMIN',
  status: 'LOCKED',
  isSuperAdmin: false,
  createdBy: ROOT_ADMIN,
});

function setup(opts: { affected?: number; row?: User | null; actor?: User | null } = {}) {
  const targetRow = 'row' in opts ? opts.row : makeUser();
  const actorRow = 'actor' in opts ? opts.actor : ROOT_ROW;
  const users = {
    update: jest.fn().mockResolvedValue({ affected: opts.affected ?? 1 }),
    findOneBy: jest.fn(async (where: { id?: string }) => {
      if (where.id === ROOT_ADMIN || where.id === SUPER_ADMIN || where.id === NORMAL_ADMIN) {
        if (targetRow && targetRow.id === where.id) return targetRow;
        return actorRow;
      }
      return targetRow;
    }),
  };
  const refreshTokens = { revokeAllForUser: jest.fn().mockResolvedValue(1) };
  const service = new UserAdminService(
    users as never,
    refreshTokens as never,
    {} as never,
    { setContext: jest.fn(), info: jest.fn(), warn: jest.fn() } as never,
  );
  return { service, users, refreshTokens };
}

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'khong-loi',
    (e: { code?: string }) => e.code,
  );

describe('UserAdminService.lock (test 22)', () => {
  it('một UPDATE có điều kiện status <> LOCKED ghi LOCKED, locked_by, lý do; rồi thu hồi MỌI phiên', async () => {
    const { service, users, refreshTokens } = setup();
    const result = await service.lock(ROOT_ADMIN, TARGET, 'Nghi ngờ lừa đảo');

    expect(users.update).toHaveBeenCalledTimes(1);
    const [where, set] = users.update.mock.calls[0];
    expect(where).toEqual({ id: TARGET, status: Not(In(['LOCKED', 'DELETED'])) });
    expect(set).toMatchObject({
      status: 'LOCKED',
      lockedBy: ROOT_ADMIN,
      lockReason: 'Nghi ngờ lừa đảo',
    });
    expect(typeof set.lockedAt).toBe('function');
    expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith(TARGET);
    expect(result).toMatchObject({ id: TARGET, status: 'LOCKED' });
  });

  it('Admin thường vẫn khóa được TENANT / LANDLORD bình thường', async () => {
    const { service } = setup({ actor: NORMAL_ROW, row: makeUser({ role: 'LANDLORD' }) });
    await expect(service.lock(NORMAL_ADMIN, TARGET, 'vi phạm')).resolves.toMatchObject({
      role: 'LANDLORD',
      status: 'LOCKED',
    });
  });

  it('Admin thường khóa ADMIN khác -> 403 IDENTITY_SUPER_ADMIN_REQUIRED', async () => {
    const { service, users, refreshTokens } = setup({ actor: NORMAL_ROW, row: CHILD_ADMIN_ROW });
    expect(await codeOf(service.lock(NORMAL_ADMIN, TARGET, 'x'))).toBe(
      IdentityError.SUPER_ADMIN_REQUIRED,
    );
    expect(users.update).not.toHaveBeenCalled();
    expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('Super Admin khóa được cả Super Admin khác (2 cấp quyền ngang nhau)', async () => {
    const { service } = setup({
      actor: SUPER_ROW,
      row: makeUser({ id: TARGET, role: 'ADMIN', status: 'LOCKED', isSuperAdmin: true }),
    });
    await expect(service.lock(SUPER_ADMIN, TARGET, 'x')).resolves.toMatchObject({
      role: 'ADMIN',
      status: 'LOCKED',
    });
  });

  it('Super Admin / Admin gốc khóa được ADMIN con khác', async () => {
    const { service } = setup({ actor: SUPER_ROW, row: CHILD_ADMIN_ROW });
    await expect(service.lock(SUPER_ADMIN, TARGET, 'x')).resolves.toMatchObject({ role: 'ADMIN' });
  });

  it('trạng thái LOCKED được commit TRƯỚC khi thu hồi phiên', async () => {
    const { service, users, refreshTokens } = setup();
    await service.lock(ROOT_ADMIN, TARGET, 'x');
    expect(users.update.mock.invocationCallOrder[0]).toBeLessThan(
      refreshTokens.revokeAllForUser.mock.invocationCallOrder[0],
    );
  });

  it('khóa lần hai (UPDATE 0 dòng vì đã LOCKED): vẫn thu hồi phiên và trả 200 (idempotent)', async () => {
    const { service, refreshTokens } = setup({ affected: 0 });
    await expect(service.lock(ROOT_ADMIN, TARGET, 'lý do mới')).resolves.toMatchObject({
      status: 'LOCKED',
    });
    expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith(TARGET);
  });

  it('người dùng không tồn tại -> 404 IDENTITY_USER_NOT_FOUND, không thu hồi gì', async () => {
    const { service, refreshTokens } = setup({ affected: 0, row: null });
    expect(await codeOf(service.lock(ROOT_ADMIN, TARGET, 'x'))).toBe(IdentityError.USER_NOT_FOUND);
    expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('khóa chính mình -> 409 IDENTITY_CANNOT_LOCK_SELF, không chạm DB hay Redis', async () => {
    const { service, users, refreshTokens } = setup();
    expect(await codeOf(service.lock(ROOT_ADMIN, ROOT_ADMIN, 'x'))).toBe(
      IdentityError.CANNOT_LOCK_SELF,
    );
    expect(users.update).not.toHaveBeenCalled();
    expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('Redis lỗi khi thu hồi -> lỗi ném ra, nhưng UPDATE LOCKED đã chạy; gọi lại sẽ thu hồi tiếp', async () => {
    const { service, users, refreshTokens } = setup();
    const down = Object.assign(new Error('redis down'), { code: 'ECONNREFUSED' });
    refreshTokens.revokeAllForUser.mockRejectedValueOnce(down);
    await expect(service.lock(ROOT_ADMIN, TARGET, 'x')).rejects.toBe(down);
    expect(users.update).toHaveBeenCalledTimes(1);

    refreshTokens.revokeAllForUser.mockResolvedValueOnce(1);
    await expect(service.lock(ROOT_ADMIN, TARGET, 'x')).resolves.toBeDefined();
  });
});

describe('UserAdminService.unlock (test 22a)', () => {
  it('một UPDATE có điều kiện status = LOCKED: về ACTIVE nếu email đã xác minh, ngược lại PENDING_VERIFICATION', async () => {
    const { service, users } = setup({ row: makeUser({ status: 'ACTIVE' }) });
    const result = await service.unlock(ROOT_ADMIN, TARGET);

    expect(users.update).toHaveBeenCalledTimes(1);
    const [where, set] = users.update.mock.calls[0];
    expect(where).toEqual({ id: TARGET, status: 'LOCKED' });
    expect(set).toMatchObject({ lockedAt: null, lockedBy: null, lockReason: null });
    expect(typeof set.status).toBe('function');
    const sql = (set.status as () => string)();
    expect(sql).toContain('email_verified_at IS NOT NULL');
    expect(sql).toContain("'ACTIVE'");
    expect(sql).toContain("'PENDING_VERIFICATION'");
    expect(result.status).toBe('ACTIVE');
  });

  it('Admin thường mở khóa ADMIN khác -> 403 IDENTITY_SUPER_ADMIN_REQUIRED', async () => {
    const { service, users } = setup({ actor: NORMAL_ROW, row: CHILD_ADMIN_ROW });
    expect(await codeOf(service.unlock(NORMAL_ADMIN, TARGET))).toBe(
      IdentityError.SUPER_ADMIN_REQUIRED,
    );
    expect(users.update).not.toHaveBeenCalled();
  });

  it('không tồn tại -> 404 IDENTITY_USER_NOT_FOUND', async () => {
    const { service } = setup({ affected: 0, row: null });
    expect(await codeOf(service.unlock(ROOT_ADMIN, TARGET))).toBe(IdentityError.USER_NOT_FOUND);
  });

  it('tài khoản không bị khóa (UPDATE 0 dòng): 200, không đổi gì', async () => {
    const { service } = setup({ affected: 0, row: makeUser({ status: 'ACTIVE' }) });
    await expect(service.unlock(ROOT_ADMIN, TARGET)).resolves.toMatchObject({ status: 'ACTIVE' });
  });

  it('mở khóa KHÔNG đụng phiên đăng nhập', async () => {
    const { service, refreshTokens } = setup({ row: makeUser({ status: 'ACTIVE' }) });
    await service.unlock(ROOT_ADMIN, TARGET);
    expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
  });
});

describe('Tài khoản DELETED ở khóa, mở khóa (v2.9, test 35)', () => {
  const deleted = makeUser({ role: 'ADMIN', status: 'DELETED', createdBy: ROOT_ADMIN });

  it('khóa tài khoản đã xóa → 404 IDENTITY_USER_NOT_FOUND, không thu hồi phiên', async () => {
    const { service, refreshTokens } = setup({ affected: 0, row: deleted });
    expect(await codeOf(service.lock(ROOT_ADMIN, TARGET, 'x'))).toBe(IdentityError.USER_NOT_FOUND);
    expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('mở khóa tài khoản đã xóa → 404, không chạy UPDATE', async () => {
    const { service, users } = setup({ affected: 0, row: deleted });
    expect(await codeOf(service.unlock(ROOT_ADMIN, TARGET))).toBe(IdentityError.USER_NOT_FOUND);
    expect(users.update).not.toHaveBeenCalled();
  });
});
