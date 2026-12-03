import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { UpdateProfileDto } from './update-profile.dto';

/**
 * Body `PATCH /admin/users/:id` (route 18): Super Admin sửa thông tin nhân viên quản trị
 * (họ tên, số điện thoại, và cấp/thu hồi quyền Super Admin).
 */
export class UpdateAdminDto extends UpdateProfileDto {
  @ApiPropertyOptional({
    example: true,
    description: 'Cấp hoặc thu hồi quyền Super Admin (không thể tự thu hồi của chính mình)',
  })
  @IsOptional()
  @IsBoolean()
  isSuperAdmin?: boolean;
}
