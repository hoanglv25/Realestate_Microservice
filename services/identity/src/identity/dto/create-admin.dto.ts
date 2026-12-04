import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { ADMIN_PASSWORD_MIN_LENGTH } from '../seed/seed-admin';
import { PASSWORD_MAX_LENGTH, RegisterDto } from './register.dto';

/**
 * Body của `POST /admin/users` (route 17, `RE.IDENTITY/API_Spec.md §1.13`, v2.9, C49): quản trị viên tạo tài
 * khoản ADMIN khác. `email`, `fullName`, `phone` lấy nguyên từ `RegisterDto` (cùng chuẩn hóa, ràng buộc);
 * KHÔNG có `role` (luôn ADMIN, gửi `role` → 400 trường lạ). Mật khẩu tối thiểu như `seed:admin` (12).
 */
export class CreateAdminDto extends PickType(RegisterDto, ['email', 'fullName', 'phone'] as const) {
  @ApiProperty({
    example: 'Mat-khau-du-12',
    minLength: ADMIN_PASSWORD_MIN_LENGTH,
    maxLength: PASSWORD_MAX_LENGTH,
    format: 'password',
    description: 'Mật khẩu ban đầu do quản trị viên đặt; người được tạo tự đổi qua quên mật khẩu',
  })
  @IsString()
  @MinLength(ADMIN_PASSWORD_MIN_LENGTH)
  @MaxLength(PASSWORD_MAX_LENGTH)
  password!: string;

  @ApiPropertyOptional({
    example: false,
    default: false,
    description: 'Cấp quyền Super Admin (được phép thêm/sửa/khóa/xóa nhân viên quản trị khác)',
  })
  @IsOptional()
  @IsBoolean()
  isSuperAdmin?: boolean;
}
