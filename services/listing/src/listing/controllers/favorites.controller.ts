import { Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { createUuidParamPipe } from '../../common/errors/uuid-param.pipe';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { ApiEnvelope } from '../../common/response/api-envelope.decorator';
import { ListingSummaryDto } from '../dto/listing-summary.dto';
import { FavoritesService } from '../services/favorites.service';

const listingIdPipe = createUuidParamPipe('listingId');

/** BĐS yêu thích của người dùng: /api/v1/favorites */
@ApiTags('favorites')
@ApiBearerAuth()
@Controller('favorites')
export class FavoritesController {
  constructor(private readonly favorites: FavoritesService) {}

  @Get()
  @ApiOperation({ summary: 'Danh sách BĐS yêu thích của tôi (mới lưu trước)' })
  @ApiEnvelope(ListingSummaryDto, { isArray: true })
  listMine(@CurrentUser('sub') userId: string): Promise<ListingSummaryDto[]> {
    return this.favorites.listMine(userId);
  }

  @Post(':listingId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Thêm BĐS vào danh sách yêu thích' })
  @ApiNotFoundResponse({ type: ErrorResponseDto, description: 'LISTING_NOT_FOUND' })
  add(
    @CurrentUser('sub') userId: string,
    @Param('listingId', listingIdPipe) listingId: string,
  ): Promise<{ listingId: string; favorited: true }> {
    return this.favorites.add(userId, listingId);
  }

  @Delete(':listingId')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiOperation({ summary: 'Bỏ một BĐS khỏi danh sách yêu thích' })
  remove(
    @CurrentUser('sub') userId: string,
    @Param('listingId', listingIdPipe) listingId: string,
  ): Promise<void> {
    return this.favorites.remove(userId, listingId);
  }

  @Delete()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiOperation({ summary: 'Xóa toàn bộ BĐS yêu thích của tôi' })
  clearAll(@CurrentUser('sub') userId: string): Promise<void> {
    return this.favorites.clearAll(userId);
  }
}
