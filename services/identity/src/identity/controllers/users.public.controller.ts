import { Controller, Get, Param } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/auth/public.decorator';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { createUuidParamPipe } from '../../common/errors/uuid-param.pipe';
import { ApiEnvelope } from '../../common/response/api-envelope.decorator';
import { PublicUserDto } from '../dto/public-user.dto';
import { ProfileService } from '../services/profile.service';

/**
 * Hồ sơ công khai theo id: GET /api/v1/users/:id/public.
 * Chỉ trả tên, số điện thoại, vai trò và ngày tham gia (không lộ email / thông tin nhạy cảm).
 */
@ApiTags('users')
@Controller('users')
export class UsersPublicController {
  constructor(private readonly profile: ProfileService) {}

  @Public()
  @Get(':id/public')
  @ApiOperation({ summary: 'Thông tin công khai của người dùng theo id (tên, SĐT, vai trò)' })
  @ApiEnvelope(PublicUserDto)
  @ApiNotFoundResponse({ type: ErrorResponseDto, description: 'IDENTITY_USER_NOT_FOUND' })
  getPublic(@Param('id', createUuidParamPipe('id')) id: string): Promise<PublicUserDto> {
    return this.profile.getPublicProfile(id);
  }
}
