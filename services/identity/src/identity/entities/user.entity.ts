import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Vai trò trong hệ thống. ADMIN không tự đăng ký: tạo bằng script seed hoặc do quản trị viên khác tạo (v2.9, C49). */
export const USER_ROLES = ['TENANT', 'LANDLORD', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

/**
 * Trạng thái tài khoản: chưa nhập OTP, dùng được, bị quản trị viên khóa, bị quản trị viên xóa mềm (v2.9,
 * C49: chỉ tài khoản ADMIN; không route nào trả tài khoản đã xóa). Khớp CHECK `CK_users_status` của migration.
 */
export const USER_STATUSES = ['PENDING_VERIFICATION', 'ACTIVE', 'LOCKED', 'DELETED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** Vai trò người dùng được TỰ chọn khi đăng ký. */
export const SELF_REGISTER_ROLES = ['TENANT', 'LANDLORD'] as const;

@Entity({ name: 'users' })
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /**
   * Luôn lưu CHỮ THƯỜNG (AuthService chuẩn hóa trước khi ghi). Migration có thêm unique index
   * trên lower(email) để DB cũng chặn trùng không phân biệt hoa thường.
   */
  @Column({ type: 'text' })
  email!: string;

  /**
   * Hash argon2id. null = tài khoản chỉ đăng nhập bằng nhà cung cấp ngoài (Google), chưa có mật khẩu.
   */
  @Column({ name: 'password_hash', type: 'text', nullable: true })
  passwordHash!: string | null;

  @Column({ name: 'full_name', type: 'varchar', length: 200 })
  fullName!: string;

  @Column({ type: 'text' })
  role!: UserRole;

  /** Số di động Việt Nam `^0\d{9}$`, duy nhất khi có (UQ_users_phone). null = chưa khai. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  phone!: string | null;

  /** Đăng ký mới ghi PENDING_VERIFICATION; cột DB mặc định ACTIVE cho dòng có trước migration. */
  @Column({ type: 'text', default: 'ACTIVE' })
  status!: UserStatus;

  /** Có giá trị = email đã xác minh. Mở khóa dựa vào đây để chọn ACTIVE hay PENDING_VERIFICATION. */
  @Column({ name: 'email_verified_at', type: 'timestamptz', nullable: true })
  emailVerifiedAt!: Date | null;

  @Column({ name: 'locked_at', type: 'timestamptz', nullable: true })
  lockedAt!: Date | null;

  @Column({ name: 'locked_by', type: 'uuid', nullable: true })
  lockedBy!: string | null;

  @Column({ name: 'lock_reason', type: 'varchar', length: 500, nullable: true })
  lockReason!: string | null;

  /** Quản trị viên tạo tài khoản này (route 17, v2.9). null: tự đăng ký, Google, seed. */
  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy!: string | null;

  /**
   * Quyền Super Admin (chỉ áp dụng cho `role = ADMIN`): cho phép thêm/sửa/khóa/xóa tài khoản ADMIN khác.
   * Admin gốc (`createdBy === null`) luôn có quyền Super Admin và không thể bị khóa, sửa hay xóa bởi người khác.
   */
  @Column({ name: 'is_super_admin', type: 'boolean', default: false })
  isSuperAdmin!: boolean;

  /** Xóa mềm (route 19, v2.9): mốc và quản trị viên xóa; đi cùng `status = DELETED`. */
  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt!: Date | null;

  @Column({ name: 'deleted_by', type: 'uuid', nullable: true })
  deletedBy!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
