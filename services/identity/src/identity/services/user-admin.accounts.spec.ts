import { QueryFailedError, Not } from 'typeorm';
import { CreateAdminDto } from '../dto/create-admin.dto';
import { IdentityError } from '../errors/identity.errors';
import { UserAdminService } from './user-admin.service';

/**
 * Quản lý tài khoản quản trị viên (`RE.IDENTITY/API_Spec.md §1.13–1.15`, v2.9, C49): test 29–32.
 * Repository, transaction, Redis, PasswordService, logger đều là bản giả.
 */
const ADMIN = '99999999-9999-4999-8999-999999999999';
const TARGET = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const CREATED_AT = new Date('2026-12-02T10:00:00.000Z');

const adminRow = (over: Record<string, unknown> = {}) => ({
  id: TARGET,
  email: 'qt2@example.com',
  fullName: 'Quản trị Hai',
  role: 'ADMIN',
  status: 'ACTIVE',
  phone: null,
  createdAt: CREATED_AT,
  ...over,
});

/** Lỗi unique_violation như driver pg ném ra, kèm tên ràng buộc. */
const uniqueViolation = (constraint: string) =>
  new QueryFailedError(
    'INSERT ...',
    [],
    Object.assign(new Error('dup'), { code: '23505', constraint }),
  );

interface TxScript {
  active?: Array<{ id: string }>;
  target?: Record<string, unknown> | undefined;
}

function setup(opts: { tx?: TxScript } = {}) {
  /** Ghi lại mọi câu SQL chạy trong transaction, trả kết quả theo kịch bản. */
  const txQueries: Array<{ sql: string; params?: unknown[] }> = [];
  const manager = {
    query: jest.fn(async (sql: string, params?: unknown[]) => {
      txQueries.push({ sql, params });
      if (/FOR UPDATE/.test(sql)) return opts.tx?.active ?? [{ id: ADMIN }, { id: TARGET }];
      if (/^\s*SELECT role, status/.test(sql)) return opts.tx?.target ? [opts.tx.target] : [];
      return [];
    }),
  };
  const users = {
    query: jest.fn(),
    findOneBy: jest.fn(),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    manager: {
      transaction: jest.fn(async (work: (m: typeof manager) => Promise<unknown>) => {
        const result = await work(manager);
        txQueries.push({ sql: 'COMMIT' });
        return result;
      }),
    },
  };
  const refreshTokens = { revokeAllForUser: jest.fn().mockResolvedValue(1) };
  const passwords = { hash: jest.fn().mockResolvedValue('$argon2id$hash') };
  const logger = { setContext: jest.fn(), info: jest.fn(), warn: jest.fn() };
  const service = new UserAdminService(
    users as never,
    refreshTokens as never,
    passwords as never,
    logger as never,
  );
  return { service, users, manager, txQueries, refreshTokens, passwords, logger };
}

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'khong-loi',
    (e: { code?: string }) => e.code,
  );

const createDto = (over: Partial<CreateAdminDto> = {}): CreateAdminDto =>
  Object.assign(new CreateAdminDto(), {
    email: 'qt2@example.com',
    password: 'Mat-khau-du-12',
    fullName: 'Quản trị Hai',
    ...over,
  });

describe('UserAdminService.createAdmin (route 17, test 29)', () => {
  it('băm mật khẩu rồi một INSERT ... RETURNING: role ADMIN, ACTIVE, đã xác minh, created_by = người tạo', async () => {
    const { service, users, passwords, logger } = setup();
    users.query.mockResolvedValue([adminRow({ phone: '0912345678' })]);

    const result = await service.createAdmin(ADMIN, createDto({ phone: '0912345678' }));

    expect(passwords.hash).toHaveBeenCalledWith('Mat-khau-du-12');
    expect(users.query).toHaveBeenCalledTimes(1);
    const [sql, params] = users.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(/INSERT INTO "?users"?/);
    expect(sql).toContain("'ADMIN'");
    expect(sql).toContain("'ACTIVE'");
    expect(sql).toMatch(/email_verified_at/);
    expect(sql).toMatch(/now\(\)/);
    expect(sql).toMatch(/RETURNING/);
    expect(sql).not.toMatch(/RETURNING[^;]*password_hash/);
    expect(params).toEqual([
      'qt2@example.com',
      '$argon2id$hash',
      'Quản trị Hai',
      '0912345678',
      ADMIN,
    ]);
    expect(result).toEqual({
      id: TARGET,
      email: 'qt2@example.com',
      fullName: 'Quản trị Hai',
      role: 'ADMIN',
      status: 'ACTIVE',
      phone: '0912345678',
      createdAt: CREATED_AT.toISOString(),
    });
    expect(result).not.toHaveProperty('passwordHash');
    // Log không chứa email, mật khẩu
    const logged = JSON.stringify(logger.info.mock.calls);
    expect(logged).toContain('ADMIN_CREATED');
    expect(logged).not.toContain('qt2@example.com');
    expect(logged).not.toContain('Mat-khau-du-12');
  });

  it('không có phone → ghi NULL', async () => {
    const { service, users } = setup();
    users.query.mockResolvedValue([adminRow()]);
    await service.createAdmin(ADMIN, createDto());
    expect((users.query.mock.calls[0] as [string, unknown[]])[1][3]).toBeNull();
  });

  it('trùng email (UQ_users_email_lower, kể cả tài khoản đã xóa) → 409 IDENTITY_EMAIL_TAKEN', async () => {
    const { service, users } = setup();
    users.query.mockRejectedValue(uniqueViolation('UQ_users_email_lower'));
    expect(await codeOf(service.createAdmin(ADMIN, createDto()))).toBe(IdentityError.EMAIL_TAKEN);
  });

  it('trùng số điện thoại (UQ_users_phone) → 409 IDENTITY_PHONE_TAKEN', async () => {
    const { service, users } = setup();
    users.query.mockRejectedValue(uniqueViolation('UQ_users_phone'));
    expect(await codeOf(service.createAdmin(ADMIN, createDto({ phone: '0912345678' })))).toBe(
      IdentityError.PHONE_TAKEN,
    );
  });

  it('lỗi DB khác: ném nguyên lỗi (500 ở filter), không đổi thành 409', async () => {
    const { service, users } = setup();
    const boom = new Error('mất kết nối');
    users.query.mockRejectedValue(boom);
    await expect(service.createAdmin(ADMIN, createDto())).rejects.toBe(boom);
  });
});

describe('UserAdminService.updateAdmin (route 18, test 30)', () => {
  it('sửa fullName, phone: null xóa số; UPDATE có điều kiện role ADMIN, chưa xóa; trả UserDto đọc lại', async () => {
    const { service, users } = setup();
    users.findOneBy
      .mockResolvedValueOnce(adminRow())
      .mockResolvedValueOnce(adminRow({ fullName: 'Tên mới', phone: null }));

    const result = await service.updateAdmin(TARGET, { fullName: 'Tên mới', phone: null });

    expect(users.update).toHaveBeenCalledWith(
      { id: TARGET, role: 'ADMIN', status: Not('DELETED') },
      { fullName: 'Tên mới', phone: null },
    );
    expect(result).toMatchObject({ id: TARGET, fullName: 'Tên mới', phone: null });
    expect(users.findOneBy).toHaveBeenCalledTimes(2); // ≤ 3 truy vấn: đọc, UPDATE, đọc lại
  });

  it('trường vắng mặt không bị ghi', async () => {
    const { service, users } = setup();
    users.findOneBy.mockResolvedValue(adminRow());
    await service.updateAdmin(TARGET, { phone: '0987654321' });
    expect(users.update.mock.calls[0][1]).toEqual({ phone: '0987654321' });
  });

  it('body rỗng → 400 VALIDATION_FAILED, không đọc DB', async () => {
    const { service, users } = setup();
    expect(await codeOf(service.updateAdmin(TARGET, {}))).toBe('VALIDATION_FAILED');
    expect(users.findOneBy).not.toHaveBeenCalled();
  });

  it.each([
    ['không tồn tại', null],
    ['đã DELETED', adminRow({ status: 'DELETED' })],
  ])('%s → 404 IDENTITY_USER_NOT_FOUND, không UPDATE', async (_n, row) => {
    const { service, users } = setup();
    users.findOneBy.mockResolvedValue(row);
    expect(await codeOf(service.updateAdmin(TARGET, { fullName: 'X' }))).toBe(
      IdentityError.USER_NOT_FOUND,
    );
    expect(users.update).not.toHaveBeenCalled();
  });

  it.each(['TENANT', 'LANDLORD'])('tài khoản %s → 409 IDENTITY_NOT_ADMIN_ACCOUNT', async (role) => {
    const { service, users } = setup();
    users.findOneBy.mockResolvedValue(adminRow({ role }));
    expect(await codeOf(service.updateAdmin(TARGET, { fullName: 'X' }))).toBe(
      IdentityError.NOT_ADMIN_ACCOUNT,
    );
    expect(users.update).not.toHaveBeenCalled();
  });

  it('sửa được tài khoản ADMIN đang LOCKED', async () => {
    const { service, users } = setup();
    users.findOneBy.mockResolvedValue(adminRow({ status: 'LOCKED' }));
    expect(await codeOf(service.updateAdmin(TARGET, { fullName: 'X' }))).toBe('khong-loi');
  });

  it('trùng số điện thoại → 409 IDENTITY_PHONE_TAKEN', async () => {
    const { service, users } = setup();
    users.findOneBy.mockResolvedValue(adminRow());
    users.update.mockRejectedValue(uniqueViolation('UQ_users_phone'));
    expect(await codeOf(service.updateAdmin(TARGET, { phone: '0912345678' }))).toBe(
      IdentityError.PHONE_TAKEN,
    );
  });

  it('bị xóa giữa lúc đọc và UPDATE (0 dòng) → 404', async () => {
    const { service, users } = setup();
    users.findOneBy.mockResolvedValue(adminRow());
    users.update.mockResolvedValue({ affected: 0 });
    expect(await codeOf(service.updateAdmin(TARGET, { fullName: 'X' }))).toBe(
      IdentityError.USER_NOT_FOUND,
    );
  });
});

describe('UserAdminService.deleteAdmin (route 19, test 31–32)', () => {
  it('xóa chính mình → 409 IDENTITY_CANNOT_DELETE_SELF trước mọi truy vấn', async () => {
    const { service, users, refreshTokens } = setup();
    expect(await codeOf(service.deleteAdmin(ADMIN, ADMIN))).toBe(IdentityError.CANNOT_DELETE_SELF);
    expect(users.manager.transaction).not.toHaveBeenCalled();
    expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('hợp lệ: khóa các ADMIN ACTIVE (ORDER BY id FOR UPDATE), đọc mục tiêu, UPDATE DELETED; commit RỒI mới thu hồi phiên', async () => {
    const { service, txQueries, refreshTokens, logger } = setup({
      tx: { target: { role: 'ADMIN', status: 'ACTIVE' } },
    });

    await service.deleteAdmin(ADMIN, TARGET);

    const sqls = txQueries.map((q) => q.sql);
    expect(sqls).toHaveLength(4); // 3 truy vấn + COMMIT
    expect(sqls[0]).toMatch(
      /role = 'ADMIN' AND status = 'ACTIVE'[\s\S]*ORDER BY id[\s\S]*FOR UPDATE/,
    );
    expect(sqls[1]).toMatch(/SELECT role, status FROM users WHERE id = \$1/);
    expect(txQueries[1].params).toEqual([TARGET]);
    expect(sqls[2]).toMatch(
      /UPDATE users SET status = 'DELETED', deleted_at = now\(\), deleted_by = \$2/,
    );
    expect(sqls[2]).toMatch(/status <> 'DELETED'/);
    expect(txQueries[2].params).toEqual([TARGET, ADMIN]);
    expect(sqls[3]).toBe('COMMIT');
    expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith(TARGET);
    // thu hồi phiên sau COMMIT: transaction đã xong trước khi gọi Redis
    expect(txQueries).toHaveLength(4);
    expect(JSON.stringify(logger.info.mock.calls)).toContain('ADMIN_DELETED');
  });

  it('xóa được ADMIN đang LOCKED kể cả khi chỉ còn người gọi ACTIVE', async () => {
    const { service, txQueries } = setup({
      tx: { active: [{ id: ADMIN }], target: { role: 'ADMIN', status: 'LOCKED' } },
    });
    await service.deleteAdmin(ADMIN, TARGET);
    expect(txQueries.some((q) => /UPDATE users SET status = 'DELETED'/.test(q.sql))).toBe(true);
  });

  it('không tồn tại → 404, không UPDATE, không thu hồi', async () => {
    const { service, txQueries, refreshTokens } = setup({ tx: { target: undefined } });
    expect(await codeOf(service.deleteAdmin(ADMIN, TARGET))).toBe(IdentityError.USER_NOT_FOUND);
    expect(txQueries.some((q) => /^UPDATE/.test(q.sql))).toBe(false);
    expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
  });

  it.each(['TENANT', 'LANDLORD'])('tài khoản %s → 409 IDENTITY_NOT_ADMIN_ACCOUNT', async (role) => {
    const { service, txQueries, refreshTokens } = setup({
      tx: { target: { role, status: 'ACTIVE' } },
    });
    expect(await codeOf(service.deleteAdmin(ADMIN, TARGET))).toBe(IdentityError.NOT_ADMIN_ACCOUNT);
    expect(txQueries.some((q) => /^UPDATE/.test(q.sql))).toBe(false);
    expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('mục tiêu là ADMIN ACTIVE duy nhất (người gọi đang bị khóa) → 409 IDENTITY_LAST_ADMIN', async () => {
    const { service, txQueries, refreshTokens } = setup({
      tx: { active: [{ id: TARGET }], target: { role: 'ADMIN', status: 'ACTIVE' } },
    });
    expect(await codeOf(service.deleteAdmin(ADMIN, TARGET))).toBe(IdentityError.LAST_ADMIN);
    expect(txQueries.some((q) => /^UPDATE/.test(q.sql))).toBe(false);
    expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('còn ADMIN ACTIVE khác (không phải người gọi) thì xóa được', async () => {
    const { service, refreshTokens } = setup({
      tx: { active: [{ id: OTHER }, { id: TARGET }], target: { role: 'ADMIN', status: 'ACTIVE' } },
    });
    expect(await codeOf(service.deleteAdmin(ADMIN, TARGET))).toBe('khong-loi');
    expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith(TARGET);
  });

  it('đã DELETED: không UPDATE nhưng vẫn thu hồi phiên (gọi lại sau lần Redis lỗi), không lỗi', async () => {
    const { service, txQueries, refreshTokens } = setup({
      tx: { target: { role: 'ADMIN', status: 'DELETED' } },
    });
    expect(await codeOf(service.deleteAdmin(ADMIN, TARGET))).toBe('khong-loi');
    expect(txQueries.some((q) => /^UPDATE/.test(q.sql))).toBe(false);
    expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith(TARGET);
  });

  it('test 32: Redis lỗi khi thu hồi → ném lỗi (503 ở filter); UPDATE đã commit trước đó', async () => {
    const { service, txQueries, refreshTokens } = setup({
      tx: { target: { role: 'ADMIN', status: 'ACTIVE' } },
    });
    const redisDown = new Error('Redis không sẵn sàng');
    refreshTokens.revokeAllForUser.mockRejectedValue(redisDown);
    await expect(service.deleteAdmin(ADMIN, TARGET)).rejects.toBe(redisDown);
    expect(txQueries.map((q) => q.sql)).toContain('COMMIT');
  });
});
