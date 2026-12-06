import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { OutboxService } from '../../messaging/outbox.service';
import { PublicUserDto } from '../dto/public-user.dto';
import { UpdateProfileDto } from '../dto/update-profile.dto';
import { UserDto } from '../dto/user.dto';
import { User } from '../entities/user.entity';
import { phoneTaken, userNotFound } from '../errors/identity.errors';
import { uniqueViolationConstraint } from './unique-violation';

/** Hồ sơ của chính người đăng nhập (route 15) và thông tin công khai theo id. */
@Injectable()
export class ProfileService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @Optional() private readonly outbox?: OutboxService,
  ) {}

  /** Tra thông tin công khai (tên, SĐT, vai trò) để hiện chủ trọ trên chi tiết tin và khung chat. */
  async getPublicProfile(userId: string): Promise<PublicUserDto> {
    const user = await this.users.findOne({
      select: { id: true, fullName: true, phone: true, role: true, status: true, createdAt: true },
      where: { id: userId },
    });
    if (!user || user.status === 'DELETED') throw userNotFound();
    return PublicUserDto.from(user);
  }

  /**
   * `PATCH /users/me`: sửa họ tên, số điện thoại. Chỉ ghi trường có mặt; `phone: null` xóa số. Trùng số của
   * người khác -> `409 IDENTITY_PHONE_TAKEN` (ràng buộc duy nhất của DB quyết định, không SELECT trước).
   */
  async update(userId: string, dto: UpdateProfileDto): Promise<UserDto> {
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

    // UPDATE và ghi outbox chung một transaction: OutboxService.add từ chối manager ngoài transaction,
    // và đổi tên phải cùng thành công hoặc cùng thất bại với event identity.profile-updated.
    const user = await this.users.manager.transaction(async (manager) => {
      let affected: number | undefined;
      try {
        // v2.9: tài khoản đã xóa mềm không sửa được (0 dòng → 401 như user không còn)
        ({ affected } = await manager.update(
          User,
          { id: userId, status: Not('DELETED') },
          changes,
        ));
      } catch (err) {
        if (uniqueViolationConstraint(err) !== undefined) throw phoneTaken();
        throw err;
      }
      const row = affected ? await manager.findOneBy(User, { id: userId }) : null;
      if (!row) {
        // Token còn hạn nhưng user đã bị xóa (giống GET /me)
        throw new AppException(ErrorCode.AUTH_TOKEN_INVALID, 'Token không hợp lệ', 401);
      }
      if (dto.fullName !== undefined && this.outbox) {
        await this.outbox.add(manager, 'identity.profile-updated', {
          userId: row.id,
          fullName: row.fullName,
          role: row.role,
        });
      }
      return row;
    });
    return UserDto.from(user);
  }
}
