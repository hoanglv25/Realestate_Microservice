import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AMENITIES,
  LISTING_STATUSES,
  LISTING_TYPES,
  ListingStatus,
  ListingType,
  PROPERTY_TYPES,
  PropertyType,
} from '../entities/listing.enums';

/**
 * Một tin trong kết quả tìm kiếm (`GET /listings`, `RE.LISTING/API_Spec.md §1.4`). Bản gọn của
 * `ListingDto` cho trang kết quả: có ảnh bìa và khoảng cách, không có `description`, `images[]`,
 * `approvalStatus`, `rejectReason`, `updatedAt` (xem chi tiết ở `GET /listings/:id`).
 */
export class ListingSummaryDto {
  @ApiProperty() id!: string;
  @ApiProperty() ownerId!: string;
  @ApiProperty({ enum: LISTING_TYPES, description: 'v2.0: RENT (cho thuê) | SALE (cần bán)' })
  listingType!: ListingType;
  @ApiProperty() title!: string;
  @ApiProperty({ enum: PROPERTY_TYPES }) propertyType!: PropertyType;
  @ApiProperty({ type: 'integer' }) priceVnd!: number;
  @ApiProperty({
    type: 'integer',
    nullable: true,
    description: 'null khi listingType = SALE (v2.0)',
  })
  depositAmountVnd!: number | null;
  @ApiProperty({ type: 'number' }) areaM2!: number;
  @ApiProperty({
    type: 'integer',
    nullable: true,
    description: 'v2.1: số phòng ngủ; null = chưa khai',
  })
  bedrooms!: number | null;
  @ApiProperty({
    type: 'integer',
    nullable: true,
    description: 'v2.1: số phòng tắm; null = chưa khai',
  })
  bathrooms!: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) address!: string | null;
  @ApiProperty({ format: 'uuid', description: 'Tỉnh/thành (RE.LOCATION)' }) cityId!: string;
  @ApiProperty({ example: 'Hà Nội', description: 'Tên tỉnh/thành, đọc từ danh mục' }) city!: string;
  @ApiProperty({ format: 'uuid', description: 'Quận/huyện (RE.LOCATION)' }) districtId!: string;
  @ApiProperty({ example: 'Hai Bà Trưng', description: 'Tên quận/huyện, đọc từ danh mục' })
  district!: string;
  @ApiProperty({ enum: AMENITIES, isArray: true }) amenities!: string[];
  @ApiProperty({ type: 'number' }) lat!: number;
  @ApiProperty({ type: 'number' }) lng!: number;

  @ApiProperty({
    enum: LISTING_STATUSES,
    description: 'AVAILABLE, HELD, DEPOSITED hoặc RENTED (không bao giờ HIDDEN)',
  })
  status!: ListingStatus;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Presigned GET của ảnh bìa; null khi tin chưa có ảnh',
  })
  coverImageUrl!: string | null;

  @ApiPropertyOptional({
    type: 'integer',
    description: 'Khoảng cách (mét) từ lat/lng của request; chỉ có khi request có lat và lng',
  })
  distanceM?: number;

  @ApiProperty() createdAt!: string;
}
