import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { In, Not, Repository } from 'typeorm';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { Paginated } from '../../common/response/response-meta';
import { CreateAdminDto } from '../dto/create-admin.dto';
import { ListUsersQuery } from '../dto/list-users.query';
import { UpdateAdminDto } from '../dto/update-admin.dto';
import { UserDto } from '../dto/user.dto';
import { User } from '../entities/user.entity';
import {
  cannotDeleteSelf,
  cannotDemoteSelf,
  cannotLockSelf,
  emailTaken,
  lastAdmin,
  notAdminAccount,
  phoneTaken,
  superAdminRequired,
  userNotFound,
} from '../errors/identity.errors';
import { REFRESH_TOKEN_STORE } from '../stores/refresh-token.store';
import type { RefreshTokenStore } from '../stores/refresh-token.store';
import { PasswordService } from './password.service';
import { uniqueViolationConstraint } from './unique-violation';

const PHONE_CONSTRAINT = 'UQ_users_phone';

/** Cột trả về khi ghi bằng SQL thô, đúng các trường `UserDto.from` cần (không bao giờ có `password_hash`). */
const USER_DTO_COLUMNS = `id, email, full_name AS "fullName", role, status, phone, created_at AS "createdAt", is_super_admin AS "isSuperAdmin"`;

type UserDtoRow = Pick<
  User,
  'id' | 'email' | 'fullName' | 'role' | 'status' | 'phone' | 'createdAt' | 'isSuperAdmin'
>;

/**
 * Thao tác quản trị trên người dùng: danh sách (T2.1), khóa và mở khóa (T2.5); tạo, sửa, xóa mềm tài khoản
 * quản trị viên (T2.12, v2.9, C49).
 *
 * Chỉ có 2 cấp quản trị viên:
 * - **Super Admin** (`role = ADMIN`, `is_super_admin = true`): toàn quyền như nhau, được thêm/sửa/phân quyền/khóa/xóa
 *   các tài khoản ADMIN khác (trừ tự khóa, tự xóa, tự gỡ quyền chính mình, và luôn giữ ≥ 1 Super Admin ACTIVE).
 * - **Quản trị viên** (`role = ADMIN`, `is_super_admin = false`): toàn quyền ở các trang nghiệp vụ khác
 *   (gồm khóa/mở khóa TENANT & LANDLORD — không xóa được TENANT/LANDLORD), bị chặn 403 trên thao tác quản lý ADMIN.
 */
@Injectable()
export class UserAdminService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @Inject(REFRESH_TOKEN_STORE) private readonly refreshTokens: RefreshTokenStore,
    private readonly passwords: PasswordService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(UserAdminService.name);
  }

  private isSuperAdmin(user: Pick<User, 'role' | 'isSuperAdmin'>): boolean {
    return user.role === 'ADMIN' && Boolean(user.isSuperAdmin);
  }

  private async requireSuperAdmin(adminId: string): Promise<User> {
    const actor = await this.users.findOneBy({ id: adminId });
    if (!actor || actor.status !== 'ACTIVE' || !this.isSuperAdmin(actor)) {
      throw superAdminRequired();
    }
    return actor;
  }

  /**
   * Danh sách người dùng cho quản trị viên (route 8). Đúng 2 truy vấn (data + count, do `findAndCount`).
   * Chỉ chọn cột của `UserDto`, không bao giờ đọc `password_hash`.
   */
  async list(query: ListUsersQuery): Promise<Paginated<UserDto>> {
    const [rows, total] = await this.users.findAndCount({
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        status: true,
        phone: true,
        createdAt: true,
        isSuperAdmin: true,
      },
      // v2.9: không trả tài khoản đã xóa mềm
      where: query.role ? { role: query.role, status: Not('DELETED') } : { status: Not('DELETED') },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: query.skip,
      take: query.pageSize,
    });
    return new Paginated(rows.map(UserDto.from), query.page, query.pageSize, total);
  }

  /**
   * Khóa tài khoản (route 16, `API_Spec §1.9`).
   * - Quản trị viên thường được khóa TENANT / LANDLORD, nhưng KHÔNG được khóa tài khoản ADMIN (403).
   * - Super Admin khóa được mọi ADMIN khác (trừ tự khóa chính mình → 409).
   */
  async lock(adminId: string, userId: string, reason: string): Promise<UserDto> {
    if (adminId === userId) throw cannotLockSelf();

    const target = await this.users.findOneBy({ id: userId });
    if (!target || target.status === 'DELETED') throw userNotFound();

    if (target.role === 'ADMIN') {
      await this.requireSuperAdmin(adminId);
    }

    // v2.9: không khóa tài khoản đã xóa mềm (giữ DELETED, trả 404)
    await this.users.update(
      { id: userId, status: Not(In(['LOCKED', 'DELETED'])) },
      { status: 'LOCKED', lockedAt: () => 'now()', lockedBy: adminId, lockReason: reason },
    );
    const user = await this.users.findOneBy({ id: userId });
    if (!user || user.status === 'DELETED') throw userNotFound();

    await this.refreshTokens.revokeAllForUser(userId);
    return UserDto.from(user);
  }

  /**
   * Mở khóa (route 16): về trạng thái TRƯỚC khi khóa, suy ra từ `email_verified_at`.
   * - Quản trị viên thường được mở khóa TENANT / LANDLORD, nhưng KHÔNG được mở khóa tài khoản ADMIN (403).
   */
  async unlock(adminId: string, userId: string): Promise<UserDto> {
    const target = await this.users.findOneBy({ id: userId });
    if (!target || target.status === 'DELETED') throw userNotFound();

    if (target.role === 'ADMIN') {
      await this.requireSuperAdmin(adminId);
    }

    await this.users.update(
      { id: userId, status: 'LOCKED' },
      {
        status: () =>
          `CASE WHEN email_verified_at IS NOT NULL THEN 'ACTIVE' ELSE 'PENDING_VERIFICATION' END`,
        lockedAt: null,
        lockedBy: null,
        lockReason: null,
      },
    );
    const user = await this.users.findOneBy({ id: userId });
    if (!user || user.status === 'DELETED') throw userNotFound();
    return UserDto.from(user);
  }

  /**
   * Route 17 (`API_Spec.md §1.13`): tạo tài khoản ADMIN, `ACTIVE` ngay.
   * Chỉ Super Admin mới được phép tạo.
   */
  async createAdmin(adminId: string, dto: CreateAdminDto): Promise<UserDto> {
    await this.requireSuperAdmin(adminId);

    const passwordHash = await this.passwords.hash(dto.password);
    const grantSuperAdmin = Boolean(dto.isSuperAdmin);
    let rows: UserDtoRow[];
    try {
      rows = await this.users.query(
        `INSERT INTO users (email, password_hash, full_name, phone, role, status, email_verified_at, created_by, is_super_admin)
         VALUES ($1, $2, $3, $4, 'ADMIN', 'ACTIVE', now(), $5, $6)
         RETURNING ${USER_DTO_COLUMNS}`,
        [dto.email, passwordHash, dto.fullName, dto.phone ?? null, adminId, grantSuperAdmin],
      );
    } catch (err) {
      const constraint = uniqueViolationConstraint(err);
      if (constraint !== undefined) {
        throw constraint === PHONE_CONSTRAINT ? phoneTaken() : emailTaken();
      }
      throw err;
    }
    const created = rows[0];
    this.logger.info(
      { adminId, userId: created.id, isSuperAdmin: grantSuperAdmin, action: 'ADMIN_CREATED' },
      'Tạo tài khoản quản trị viên',
    );
    return UserDto.from(created);
  }

  /**
   * Route 18 (`API_Spec.md §1.14`): sửa `fullName`, `phone`, `isSuperAdmin` của tài khoản ADMIN.
   * Chỉ Super Admin mới được phép sửa; không tự gỡ quyền Super Admin của chính mình.
   */
  async updateAdmin(adminId: string, userId: string, dto: UpdateAdminDto): Promise<UserDto> {
    const changes: Partial<Pick<User, 'fullName' | 'phone' | 'isSuperAdmin'>> = {};
    if (dto.fullName !== undefined) changes.fullName = dto.fullName;
    if (dto.phone !== undefined) changes.phone = dto.phone;
    if (dto.isSuperAdmin !== undefined) changes.isSuperAdmin = dto.isSuperAdmin;
    if (Object.keys(changes).length === 0) {
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        'Cần ít nhất một trường để sửa: fullName, phone hoặc isSuperAdmin',
        400,
      );
    }

    await this.requireSuperAdmin(adminId);

    const user = await this.users.findOneBy({ id: userId });
    if (!user || user.status === 'DELETED') throw userNotFound();
    if (user.role !== 'ADMIN') throw notAdminAccount();

    if (adminId === userId && dto.isSuperAdmin === false) throw cannotDemoteSelf();

    let affected: number | undefined;
    try {
      ({ affected } = await this.users.update(
        { id: userId, role: 'ADMIN', status: Not('DELETED') },
        changes,
      ));
    } catch (err) {
      if (uniqueViolationConstraint(err) !== undefined) throw phoneTaken();
      throw err;
    }
    const updated = affected ? await this.users.findOneBy({ id: userId }) : null;
    if (!updated) throw userNotFound();
    return UserDto.from(updated);
  }

  /**
   * Route 19 (`API_Spec.md §1.15`, `Processing_Flow.md §3e`): xóa mềm tài khoản ADMIN (chỉ ADMIN, không xóa TENANT/LANDLORD).
   * Chỉ Super Admin mới được phép xóa; không tự xóa chính mình; phải còn ≥ 1 ADMIN ACTIVE (và ≥ 1 Super Admin ACTIVE).
   */
  async deleteAdmin(adminId: string, userId: string): Promise<void> {
    if (adminId === userId) throw cannotDeleteSelf();

    await this.requireSuperAdmin(adminId);

    await this.users.manager.transaction(async (manager) => {
      const active: Array<{ id: string; isSuperAdmin?: boolean }> = await manager.query(
        `SELECT id, is_super_admin AS "isSuperAdmin" FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' ORDER BY id FOR UPDATE`,
      );
      const [target]: Array<Pick<User, 'role' | 'status' | 'isSuperAdmin'>> = await manager.query(
        `SELECT role, status, is_super_admin AS "isSuperAdmin" FROM users WHERE id = $1`,
        [userId],
      );
      if (!target) throw userNotFound();
      if (target.role !== 'ADMIN') throw notAdminAccount();
      if (target.status === 'DELETED') return; // gọi lại: chỉ thu hồi phiên
      if (target.status === 'ACTIVE' && !active.some((a) => a.id !== userId)) throw lastAdmin();
      if (
        target.status === 'ACTIVE' &&
        target.isSuperAdmin &&
        !active.some((a) => a.id !== userId && a.isSuperAdmin)
      ) {
        throw lastAdmin();
      }
      await manager.query(
        `UPDATE users SET status = 'DELETED', deleted_at = now(), deleted_by = $2
          WHERE id = $1 AND status <> 'DELETED'`,
        [userId, adminId],
      );
    });

    await this.refreshTokens.revokeAllForUser(userId);
    this.logger.info({ adminId, userId, action: 'ADMIN_DELETED' }, 'Xóa tài khoản quản trị viên');
  }
}
