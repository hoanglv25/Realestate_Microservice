import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNoContentResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { createUuidParamPipe } from '../../common/errors/uuid-param.pipe';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { Idempotent } from '../../common/idempotency/idempotent.decorator';
import { ApiEnvelope } from '../../common/response/api-envelope.decorator';
import type { Paginated } from '../../common/response/response-meta';
import { CreateAdminDto } from '../dto/create-admin.dto';
import { ListUsersQuery } from '../dto/list-users.query';
import { LockUserDto } from '../dto/lock-user.dto';
import { UpdateAdminDto } from '../dto/update-admin.dto';
import { UserDto } from '../dto/user.dto';
import { UserAdminService } from '../services/user-admin.service';

/**
 * Quản trị người dùng: /api/v1/admin/users (route 8 danh sách, route 16 khóa và mở khóa; v2.9, C49: route
 * 17–19 tạo, sửa, xóa mềm tài khoản quản trị viên). Chỉ ADMIN
 * (`@Roles`); gateway cũng chặn thô `/api/v1/admin/*`.
 */
@ApiTags('admin')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('admin/users')
export class UsersAdminController {
  constructor(private readonly admin: UserAdminService) {}

  @Get()
  @ApiOperation({ summary: 'Danh sách người dùng (phân trang, lọc theo vai trò)' })
  @ApiEnvelope(UserDto, { isArray: true })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto, description: 'FORBIDDEN_ROLE' })
  list(@Query() query: ListUsersQuery): Promise<Paginated<UserDto>> {
    return this.admin.list(query);
  }

  @Post(':id/lock')
  @HttpCode(200)
  @ApiOperation({ summary: 'Khóa tài khoản: chặn đăng nhập, thu hồi mọi phiên (idempotent)' })
  @ApiEnvelope(UserDto)
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto, description: 'FORBIDDEN_ROLE' })
  @ApiNotFoundResponse({ type: ErrorResponseDto, description: 'IDENTITY_USER_NOT_FOUND' })
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'IDENTITY_CANNOT_LOCK_SELF' })
  lock(
    @CurrentUser('sub') adminId: string,
    @Param('id', createUuidParamPipe('id')) id: string,
    @Body() dto: LockUserDto,
  ): Promise<UserDto> {
    return this.admin.lock(adminId, id, dto.reason);
  }

  @Post(':id/unlock')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Mở khóa: về ACTIVE nếu email đã xác minh, ngược lại PENDING_VERIFICATION',
  })
  @ApiEnvelope(UserDto)
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({
    type: ErrorResponseDto,
    description: 'FORBIDDEN_ROLE, IDENTITY_SUPER_ADMIN_REQUIRED',
  })
  @ApiNotFoundResponse({ type: ErrorResponseDto, description: 'IDENTITY_USER_NOT_FOUND' })
  unlock(
    @CurrentUser('sub') adminId: string,
    @Param('id', createUuidParamPipe('id')) id: string,
  ): Promise<UserDto> {
    return this.admin.unlock(adminId, id);
  }

  @Post()
  @Idempotent()
  @ApiOperation({
    summary: 'Tạo tài khoản quản trị viên (ACTIVE ngay, mật khẩu do quản trị viên đặt, ≥ 12 ký tự)',
  })
  @ApiEnvelope(UserDto, { status: HttpStatus.CREATED })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'VALIDATION_FAILED, IDEMPOTENCY_KEY_REQUIRED',
  })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto, description: 'FORBIDDEN_ROLE' })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'IDENTITY_EMAIL_TAKEN, IDENTITY_PHONE_TAKEN, IDEMPOTENCY_IN_PROGRESS',
  })
  create(@CurrentUser('sub') adminId: string, @Body() dto: CreateAdminDto): Promise<UserDto> {
    return this.admin.createAdmin(adminId, dto);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Sửa họ tên, số điện thoại hoặc quyền Super Admin của tài khoản quản trị viên',
  })
  @ApiEnvelope(UserDto)
  @ApiBadRequestResponse({ type: ErrorResponseDto, description: 'VALIDATION_FAILED' })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({
    type: ErrorResponseDto,
    description: 'FORBIDDEN_ROLE, IDENTITY_SUPER_ADMIN_REQUIRED',
  })
  @ApiNotFoundResponse({ type: ErrorResponseDto, description: 'IDENTITY_USER_NOT_FOUND' })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'IDENTITY_NOT_ADMIN_ACCOUNT, IDENTITY_PHONE_TAKEN, IDENTITY_CANNOT_DEMOTE_SELF',
  })
  update(
    @CurrentUser('sub') adminId: string,
    @Param('id', createUuidParamPipe('id')) id: string,
    @Body() dto: UpdateAdminDto,
  ): Promise<UserDto> {
    return this.admin.updateAdmin(adminId, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Xóa mềm tài khoản quản trị viên, thu hồi mọi phiên (chỉ Super Admin; không tự xóa, phải còn ≥ 1 Super Admin ACTIVE)',
  })
  @ApiNoContentResponse({ description: 'Đã xóa (gọi lại tài khoản đã xóa cũng 204)' })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({
    type: ErrorResponseDto,
    description: 'FORBIDDEN_ROLE, IDENTITY_SUPER_ADMIN_REQUIRED',
  })
  @ApiNotFoundResponse({ type: ErrorResponseDto, description: 'IDENTITY_USER_NOT_FOUND' })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'IDENTITY_CANNOT_DELETE_SELF, IDENTITY_NOT_ADMIN_ACCOUNT, IDENTITY_LAST_ADMIN',
  })
  remove(
    @CurrentUser('sub') adminId: string,
    @Param('id', createUuidParamPipe('id')) id: string,
  ): Promise<void> {
    return this.admin.deleteAdmin(adminId, id);
  }
}
