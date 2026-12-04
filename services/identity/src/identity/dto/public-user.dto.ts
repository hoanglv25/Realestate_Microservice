import { ApiProperty } from '@nestjs/swagger';
import { USER_ROLES } from '../entities/user.entity';
import type { User, UserRole } from '../entities/user.entity';

/**
 * Thông tin công khai tối thiểu của người dùng (dùng để hiện tên, SĐT chủ trọ trên chi tiết tin và khung chat).
 * KHÔNG bao giờ trả email, passwordHash, status hay dữ liệu nhạy cảm.
 */
export class PublicUserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Nguyễn Văn Hùng' })
  fullName!: string;

  @ApiProperty({ type: String, nullable: true, example: '0912345678' })
  phone!: string | null;

  @ApiProperty({ enum: USER_ROLES })
  role!: UserRole;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  static from(user: Pick<User, 'id' | 'fullName' | 'phone' | 'role' | 'createdAt'>): PublicUserDto {
    return {
      id: user.id,
      fullName: user.fullName,
      phone: user.phone,
      role: user.role,
      createdAt: user.createdAt.toISOString(),
    };
  }
}
