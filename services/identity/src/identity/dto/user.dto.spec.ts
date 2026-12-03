import { UserDto } from './user.dto';
import type { User } from '../entities/user.entity';

const row = {
  id: '0b0a8b5e-7f9e-4c3a-9d2a-2f5f4b9c1a11',
  email: 'a@example.com',
  fullName: 'An',
  role: 'TENANT',
  status: 'PENDING_VERIFICATION',
  phone: null,
  createdAt: new Date('2026-11-20T10:00:00.000Z'),
  isSuperAdmin: false,
} as const;

describe('UserDto.from (API_Spec §1.12)', () => {
  it('trả đủ các trường cơ bản cùng isSuperAdmin', () => {
    expect(UserDto.from(row)).toEqual({
      id: row.id,
      email: 'a@example.com',
      fullName: 'An',
      role: 'TENANT',
      status: 'PENDING_VERIFICATION',
      phone: null,
      createdAt: '2026-11-20T10:00:00.000Z',
      isSuperAdmin: false,
    });
  });

  it('chỉ role ADMIN với isSuperAdmin = true mới trả isSuperAdmin = true', () => {
    expect(UserDto.from({ ...row, role: 'ADMIN', isSuperAdmin: true }).isSuperAdmin).toBe(true);
    expect(UserDto.from({ ...row, role: 'ADMIN', isSuperAdmin: false }).isSuperAdmin).toBe(false);
    expect(UserDto.from({ ...row, role: 'TENANT', isSuperAdmin: true }).isSuperAdmin).toBe(false);
  });

  it('giữ nguyên số điện thoại đã khai', () => {
    expect(UserDto.from({ ...row, phone: '0912345678' }).phone).toBe('0912345678');
  });

  it('danh sách trắng: cột nhạy cảm của entity không lọt ra response', () => {
    const entity = {
      ...row,
      passwordHash: '$argon2id$x',
      emailVerifiedAt: new Date(),
      lockedAt: new Date(),
      lockedBy: 'admin-id',
      lockReason: 'vi phạm',
    } as unknown as User;
    const keys = Object.keys(UserDto.from(entity)).sort();
    expect(keys).toEqual([
      'createdAt',
      'email',
      'fullName',
      'id',
      'isSuperAdmin',
      'phone',
      'role',
      'status',
    ]);
  });
});
