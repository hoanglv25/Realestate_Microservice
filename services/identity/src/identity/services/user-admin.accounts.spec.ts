import { QueryFailedError, Not } from 'typeorm';
import { CreateAdminDto } from '../dto/create-admin.dto';
import { IdentityError } from '../errors/identity.errors';
import { UserAdminService } from './user-admin.service';

/**
 * Quản lý tài khoản quản trị viên (`RE.IDENTITY/API_Spec.md §1.13–1.15`, v2.9, C49) + 2 cấp Quản trị viên / Super Admin.
 */
const SUPER_ADMIN_1 = '99999999-9999-4999-8999-999999999999';
const SUPER_ADMIN_2 = '88888888-8888-4888-8888-888888888888';
const NORMAL_ADMIN = '77777777-7777-4777-8777-777777777777';
const TARGET = '11111111-1111-4111-8111-111111111111';
const CREATED_AT = new Date('2026-12-02T10:00:00.000Z');

const adminRow = (over: Record<string, unknown> = {}) => ({
  id: TARGET,
  email: 'qt2@example.com',
  fullName: 'Quản trị Hai',
  role: 'ADMIN',
  status: 'ACTIVE',
  phone: null,
  isSuperAdmin: false,
  createdAt: CREATED_AT,
  ...over,
});

const superRow1 = adminRow({
  id: SUPER_ADMIN_1,
  email: 'super1@example.com',
  fullName: 'Super Admin 1',
  isSuperAdmin: true,
});

const superRow2 = adminRow({
  id: SUPER_ADMIN_2,
  email: 'super2@example.com',
  fullName: 'Super Admin 2',
  isSuperAdmin: true,
});

const normalRow = adminRow({
  id: NORMAL_ADMIN,
  email: 'staff@example.com',
  fullName: 'Quản trị viên',
  isSuperAdmin: false,
});

const uniqueViolation = (constraint: string) =>
  new QueryFailedError(
    'INSERT ...',
    [],
    Object.assign(new Error('dup'), { code: '23505', constraint }),
  );

interface TxScript {
  active?: Array<{ id: string; isSuperAdmin?: boolean }>;
  target?: Record<string, unknown> | undefined;
}

function setup(opts: { tx?: TxScript; actor?: Record<string, unknown> | null } = {}) {
  const actor = 'actor' in opts ? opts.actor : superRow1;
  const txQueries: Array<{ sql: string; params?: unknown[] }> = [];
  const manager = {
    query: jest.fn(async (sql: string, params?: unknown[]) => {
      txQueries.push({ sql, params });
      if (/FOR UPDATE/.test(sql)) {
        return (
          opts.tx?.active ?? [
            { id: SUPER_ADMIN_1, isSuperAdmin: true },
            { id: TARGET, isSuperAdmin: false },
          ]
        );
      }
      if (/^\s*SELECT role, status/.test(sql)) return opts.tx?.target ? [opts.tx.target] : [];
      return [];
    }),
  };
  const users = {
    query: jest.fn(),
    findOneBy: jest.fn(async (where: { id?: string }) => {
      if (where.id === SUPER_ADMIN_1 || where.id === SUPER_ADMIN_2 || where.id === NORMAL_ADMIN) {
        return actor;
      }
      return adminRow();
    }),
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

describe('UserAdminService.createAdmin (route 17)', () => {
  it('Super Admin tạo tài khoản ADMIN thành công (mặc định isSuperAdmin = false)', async () => {
    const { service, users, passwords, logger } = setup();
    users.query.mockResolvedValue([adminRow({ phone: '0912345678' })]);

    const result = await service.createAdmin(SUPER_ADMIN_1, createDto({ phone: '0912345678' }));

    expect(passwords.hash).toHaveBeenCalledWith('Mat-khau-du-12');
    expect(users.query).toHaveBeenCalledTimes(1);
    const [sql, params] = users.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(/INSERT INTO "?users"?/);
    expect(sql).toContain('is_super_admin');
    expect(sql).not.toMatch(/RETURNING[^;]*password_hash/);
    expect(params).toEqual([
      'qt2@example.com',
      '$argon2id$hash',
      'Quản trị Hai',
      '0912345678',
      SUPER_ADMIN_1,
      false,
    ]);
    expect(result).toEqual({
      id: TARGET,
      email: 'qt2@example.com',
      fullName: 'Quản trị Hai',
      role: 'ADMIN',
      status: 'ACTIVE',
      phone: '0912345678',
      createdAt: CREATED_AT.toISOString(),
      isSuperAdmin: false,
    });
    const logged = JSON.stringify(logger.info.mock.calls);
    expect(logged).toContain('ADMIN_CREATED');
    expect(logged).not.toContain('qt2@example.com');
    expect(logged).not.toContain('Mat-khau-du-12');
  });

  it('Super Admin tạo luôn Super Admin khác với isSuperAdmin = true', async () => {
    const { service, users } = setup({ actor: superRow2 });
    users.query.mockResolvedValue([adminRow({ isSuperAdmin: true })]);
    const result = await service.createAdmin(SUPER_ADMIN_2, createDto({ isSuperAdmin: true }));
    expect((users.query.mock.calls[0] as [string, unknown[]])[1][5]).toBe(true);
    expect(result.isSuperAdmin).toBe(true);
  });

  it('Quản trị viên thường tạo ADMIN mới → 403 IDENTITY_SUPER_ADMIN_REQUIRED', async () => {
    const { service, users, passwords } = setup({ actor: normalRow });
    expect(await codeOf(service.createAdmin(NORMAL_ADMIN, createDto()))).toBe(
      IdentityError.SUPER_ADMIN_REQUIRED,
    );
    expect(passwords.hash).not.toHaveBeenCalled();
    expect(users.query).not.toHaveBeenCalled();
  });

  it('trùng email → 409 IDENTITY_EMAIL_TAKEN', async () => {
    const { service, users } = setup();
    users.query.mockRejectedValue(uniqueViolation('UQ_users_email_lower'));
    expect(await codeOf(service.createAdmin(SUPER_ADMIN_1, createDto()))).toBe(
      IdentityError.EMAIL_TAKEN,
    );
  });

  it('trùng số điện thoại → 409 IDENTITY_PHONE_TAKEN', async () => {
    const { service, users } = setup();
    users.query.mockRejectedValue(uniqueViolation('UQ_users_phone'));
    expect(
      await codeOf(service.createAdmin(SUPER_ADMIN_1, createDto({ phone: '0912345678' }))),
    ).toBe(IdentityError.PHONE_TAKEN);
  });
});

describe('UserAdminService.updateAdmin (route 18)', () => {
  it('Super Admin sửa fullName, phone: null và cấp quyền isSuperAdmin cho ADMIN khác', async () => {
    const { service, users } = setup();
    users.findOneBy
      .mockResolvedValueOnce(superRow1)
      .mockResolvedValueOnce(adminRow())
      .mockResolvedValueOnce(adminRow({ fullName: 'Tên mới', phone: null, isSuperAdmin: true }));

    const result = await service.updateAdmin(SUPER_ADMIN_1, TARGET, {
      fullName: 'Tên mới',
      phone: null,
      isSuperAdmin: true,
    });

    expect(users.update).toHaveBeenCalledWith(
      { id: TARGET, role: 'ADMIN', status: Not('DELETED') },
      { fullName: 'Tên mới', phone: null, isSuperAdmin: true },
    );
    expect(result).toMatchObject({
      id: TARGET,
      fullName: 'Tên mới',
      phone: null,
      isSuperAdmin: true,
    });
  });

  it('Super Admin sửa được Super Admin khác (ngang quyền nhau)', async () => {
    const { service, users } = setup({ actor: superRow2 });
    users.findOneBy
      .mockResolvedValueOnce(superRow2)
      .mockResolvedValueOnce(superRow1)
      .mockResolvedValueOnce({ ...superRow1, fullName: 'Đổi tên' });

    const result = await service.updateAdmin(SUPER_ADMIN_2, SUPER_ADMIN_1, { fullName: 'Đổi tên' });
    expect(result.fullName).toBe('Đổi tên');
  });

  it('Quản trị viên thường sửa ADMIN khác → 403 IDENTITY_SUPER_ADMIN_REQUIRED', async () => {
    const { service, users } = setup({ actor: normalRow });
    expect(await codeOf(service.updateAdmin(NORMAL_ADMIN, TARGET, { fullName: 'X' }))).toBe(
      IdentityError.SUPER_ADMIN_REQUIRED,
    );
    expect(users.update).not.toHaveBeenCalled();
  });

  it('Super Admin tự gỡ quyền Super Admin của chính mình → 409 IDENTITY_CANNOT_DEMOTE_SELF', async () => {
    const { service, users } = setup({ actor: superRow2 });
    users.findOneBy.mockResolvedValueOnce(superRow2).mockResolvedValueOnce(superRow2);
    expect(
      await codeOf(service.updateAdmin(SUPER_ADMIN_2, SUPER_ADMIN_2, { isSuperAdmin: false })),
    ).toBe(IdentityError.CANNOT_DEMOTE_SELF);
    expect(users.update).not.toHaveBeenCalled();
  });

  it('body rỗng → 400 VALIDATION_FAILED', async () => {
    const { service, users } = setup();
    expect(await codeOf(service.updateAdmin(SUPER_ADMIN_1, TARGET, {}))).toBe('VALIDATION_FAILED');
    expect(users.findOneBy).not.toHaveBeenCalled();
  });

  it.each(['TENANT', 'LANDLORD'])('tài khoản %s → 409 IDENTITY_NOT_ADMIN_ACCOUNT', async (role) => {
    const { service, users } = setup();
    users.findOneBy.mockResolvedValueOnce(superRow1).mockResolvedValueOnce(adminRow({ role }));
    expect(await codeOf(service.updateAdmin(SUPER_ADMIN_1, TARGET, { fullName: 'X' }))).toBe(
      IdentityError.NOT_ADMIN_ACCOUNT,
    );
    expect(users.update).not.toHaveBeenCalled();
  });
});

describe('UserAdminService.deleteAdmin (route 19)', () => {
  it('xóa chính mình → 409 IDENTITY_CANNOT_DELETE_SELF trước mọi truy vấn', async () => {
    const { service, users, refreshTokens } = setup();
    expect(await codeOf(service.deleteAdmin(SUPER_ADMIN_1, SUPER_ADMIN_1))).toBe(
      IdentityError.CANNOT_DELETE_SELF,
    );
    expect(users.manager.transaction).not.toHaveBeenCalled();
    expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('Quản trị viên thường xóa ADMIN khác → 403 IDENTITY_SUPER_ADMIN_REQUIRED', async () => {
    const { service, users, refreshTokens } = setup({ actor: normalRow });
    expect(await codeOf(service.deleteAdmin(NORMAL_ADMIN, TARGET))).toBe(
      IdentityError.SUPER_ADMIN_REQUIRED,
    );
    expect(users.manager.transaction).not.toHaveBeenCalled();
    expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('Super Admin xóa được Super Admin khác nếu vẫn còn Super Admin ACTIVE khác', async () => {
    const { service, txQueries, refreshTokens } = setup({
      actor: superRow2,
      tx: {
        active: [
          { id: SUPER_ADMIN_1, isSuperAdmin: true },
          { id: SUPER_ADMIN_2, isSuperAdmin: true },
        ],
        target: { role: 'ADMIN', status: 'ACTIVE', isSuperAdmin: true },
      },
    });

    await service.deleteAdmin(SUPER_ADMIN_2, SUPER_ADMIN_1);
    expect(txQueries.some((q) => /UPDATE users SET status = 'DELETED'/.test(q.sql))).toBe(true);
    expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith(SUPER_ADMIN_1);
  });

  it('không được xóa Super Admin ACTIVE duy nhất → 409 IDENTITY_LAST_ADMIN', async () => {
    const { service, txQueries, refreshTokens } = setup({
      tx: {
        active: [
          { id: TARGET, isSuperAdmin: true },
          { id: NORMAL_ADMIN, isSuperAdmin: false },
        ],
        target: { role: 'ADMIN', status: 'ACTIVE', isSuperAdmin: true },
      },
    });
    expect(await codeOf(service.deleteAdmin(SUPER_ADMIN_1, TARGET))).toBe(IdentityError.LAST_ADMIN);
    expect(txQueries.some((q) => /^UPDATE/.test(q.sql))).toBe(false);
    expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
  });

  it.each(['TENANT', 'LANDLORD'])(
    'không xóa được tài khoản %s (chỉ được khóa) → 409 IDENTITY_NOT_ADMIN_ACCOUNT',
    async (role) => {
      const { service, txQueries, refreshTokens } = setup({
        tx: { target: { role, status: 'ACTIVE', isSuperAdmin: false } },
      });
      expect(await codeOf(service.deleteAdmin(SUPER_ADMIN_1, TARGET))).toBe(
        IdentityError.NOT_ADMIN_ACCOUNT,
      );
      expect(txQueries.some((q) => /^UPDATE/.test(q.sql))).toBe(false);
      expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
    },
  );
});
