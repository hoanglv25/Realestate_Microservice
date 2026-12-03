import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { In, Not, Repository } from 'typeorm';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { Paginated } from '../../common/response/response-meta';
import { CreateAdminDto } from '../dto/create-admin.dto';
import { ListUsersQuery } from '../dto/list-users.query';
import { UpdateProfileDto } from '../dto/update-profile.dto';
import { UserDto } from '../dto/user.dto';
import { User } from '../entities/user.entity';
import {
  cannotDeleteSelf,
  cannotLockSelf,
  emailTaken,
  lastAdmin,
  notAdminAccount,
  phoneTaken,
  userNotFound,
} from '../errors/identity.errors';
import { REFRESH_TOKEN_STORE } from '../stores/refresh-token.store';
import type { RefreshTokenStore } from '../stores/refresh-token.store';
import { PasswordService } from './password.service';
import { uniqueViolationConstraint } from './unique-violation';

const PHONE_CONSTRAINT = 'UQ_users_phone';

/** Cột trả về khi ghi bằng SQL thô, đúng các trường `UserDto.from` cần (không bao giờ có `password_hash`). */
const USER_DTO_COLUMNS = `id, email, full_name AS "fullName", role, status, phone, created_at AS "createdAt"`;

type UserDtoRow = Pick<
  User,
  'id' | 'email' | 'fullName' | 'role' | 'status' | 'phone' | 'createdAt'
>;

/**
 * Thao tác quản trị trên người dùng: danh sách (T2.1), khóa và mở khóa (T2.5); tạo, sửa, xóa mềm tài khoản
 * quản trị viên (T2.12, v2.9, C49).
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

  /**
   * Danh sách người dùng cho quản trị viên (route 8). Đúng 2 truy vấn (data + count, do `findAndCount`).
   * Chỉ chọn cột của `UserDto`, không bao giờ đọc `password_hash`. Sắp `created_at DESC, id DESC`
   * (khóa phụ `id` để trang không trùng, không sót khi nhiều người cùng `created_at`); index
   * `IDX_users_created_at_id`, `IDX_users_role_created_at_id`. Trang vượt quá: `items` rỗng, `total` đúng.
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
   * Khóa tài khoản (route 16, `API_Spec §1.9`). Chỉ đổi trạng thái identity: tin, đơn, tiền của người đó
   * không bị động tới.
   *
   * Thứ tự quan trọng: (1) commit `LOCKED` trước, để chặn đăng nhập mới; (2) rồi mới thu hồi mọi phiên.
   * Redis lỗi ở bước 2 thì `503`, trạng thái vẫn là `LOCKED`; quản trị viên gọi lại để thu hồi nốt
   * (idempotent: UPDATE 0 dòng vì đã khóa vẫn chạy bước 2). Access token còn hạn tối đa 15 phút.
   * Đúng 2 truy vấn DB (UPDATE, SELECT).
   */
  async lock(adminId: string, userId: string, reason: string): Promise<UserDto> {
    if (adminId === userId) throw cannotLockSelf();

    // v2.9: không khóa tài khoản đã xóa mềm (giữ DELETED, trả 404)
    await this.users.update(
      { id: userId, status: Not(In(['LOCKED', 'DELETED'])) },
      { status: 'LOCKED', lockedAt: () => 'now()', lockedBy: adminId, lockReason: reason },
    );
    // Đọc lại: phân biệt "không tồn tại" (404) với "đã khóa" (UPDATE 0 dòng), và có dữ liệu để trả
    const user = await this.users.findOneBy({ id: userId });
    if (!user || user.status === 'DELETED') throw userNotFound();

    await this.refreshTokens.revokeAllForUser(userId);
    return UserDto.from(user);
  }

  /**
   * Mở khóa (route 16): về trạng thái TRƯỚC khi khóa, suy ra từ `email_verified_at`: có thì `ACTIVE`, chưa
   * có thì `PENDING_VERIFICATION` (phải nhập OTP; dùng `resend-otp`). Xóa `locked_*`. Không phải tài khoản bị
   * khóa thì không đổi gì (vẫn 200). Không đụng phiên: phiên cũ đã bị thu hồi lúc khóa.
   */
  async unlock(userId: string): Promise<UserDto> {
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
    if (!user || user.status === 'DELETED') throw userNotFound(); // v2.9: UPDATE chỉ nhắm LOCKED
    return UserDto.from(user);
  }

  /**
   * Route 17 (`API_Spec.md §1.13`): tạo tài khoản ADMIN, `ACTIVE` ngay (không OTP, không email, không sự kiện).
   * Băm mật khẩu ngoài truy vấn, rồi một `INSERT ... RETURNING`. Trùng email (kể cả tài khoản đã xóa) hay
   * số điện thoại do ràng buộc duy nhất của DB quyết định, không `SELECT` trước. 1 truy vấn.
   */
  async createAdmin(adminId: string, dto: CreateAdminDto): Promise<UserDto> {
    const passwordHash = await this.passwords.hash(dto.password);
    let rows: UserDtoRow[];
    try {
      rows = await this.users.query(
        `INSERT INTO users (email, password_hash, full_name, phone, role, status, email_verified_at, created_by)
         VALUES ($1, $2, $3, $4, 'ADMIN', 'ACTIVE', now(), $5)
         RETURNING ${USER_DTO_COLUMNS}`,
        [dto.email, passwordHash, dto.fullName, dto.phone ?? null, adminId],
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
      { adminId, userId: created.id, action: 'ADMIN_CREATED' },
      'Tạo tài khoản quản trị viên',
    );
    return UserDto.from(created);
  }

  /**
   * Route 18 (`API_Spec.md §1.14`): sửa `fullName`, `phone` của tài khoản ADMIN (kể cả chính mình, kể cả đang
   * khóa). `UPDATE` có điều kiện `role = ADMIN AND status <> DELETED` để lời xóa chen vào giữa không bị ghi đè.
   * Tối đa 3 truy vấn (đọc, `UPDATE`, đọc lại).
   */
  async updateAdmin(userId: string, dto: UpdateProfileDto): Promise<UserDto> {
    const changes: Partial<Pick<User, 'fullName' | 'phone'>> = {};
    if (dto.fullName !== undefined) changes.fullName = dto.fullName;
    if (dto.phone !== undefined) changes.phone = dto.phone;
    if (Object.keys(changes).length === 0) {
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        'Cần ít nhất một trường để sửa: fullName hoặc phone',
        400,
      );
    }

    const user = await this.users.findOneBy({ id: userId });
    if (!user || user.status === 'DELETED') throw userNotFound();
    if (user.role !== 'ADMIN') throw notAdminAccount();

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
    if (!updated) throw userNotFound(); // bị xóa giữa lúc đọc và UPDATE
    return UserDto.from(updated);
  }

  /**
   * Route 19 (`API_Spec.md §1.15`, `Processing_Flow.md §3e`): xóa mềm tài khoản ADMIN.
   *
   * Trong một transaction: khóa MỌI dòng quản trị viên `ACTIVE` theo thứ tự `id` (hai lời xóa đồng thời xếp
   * hàng, cùng thứ tự khóa nên không deadlock), đọc mục tiêu, kiểm "còn ít nhất một ADMIN ACTIVE", rồi
   * `UPDATE ... DELETED`. Commit RỒI mới thu hồi phiên (như khóa): Redis lỗi thì lỗi lan ra (503), trạng thái
   * vẫn `DELETED`; gọi lại thì nhánh "đã DELETED" chỉ thu hồi phiên (idempotent). 3 truy vấn + Redis.
   */
  async deleteAdmin(adminId: string, userId: string): Promise<void> {
    if (adminId === userId) throw cannotDeleteSelf();

    await this.users.manager.transaction(async (manager) => {
      const active: Array<{ id: string }> = await manager.query(
        `SELECT id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' ORDER BY id FOR UPDATE`,
      );
      const [target]: Array<Pick<User, 'role' | 'status'>> = await manager.query(
        `SELECT role, status FROM users WHERE id = $1`,
        [userId],
      );
      if (!target) throw userNotFound();
      if (target.role !== 'ADMIN') throw notAdminAccount();
      if (target.status === 'DELETED') return; // gọi lại: chỉ thu hồi phiên
      if (target.status === 'ACTIVE' && !active.some((a) => a.id !== userId)) throw lastAdmin();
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
