import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import {
  AMENITIES,
  Amenity,
  LISTING_TYPES,
  ListingType,
  MAX_ROOMS,
  PROPERTY_TYPES,
  PropertyType,
} from '../entities/listing.enums';
import { MIN_RENT_PRICE_MESSAGE, MIN_RENT_PRICE_VND } from '../services/listing-deposit.rules';
import { trim } from './trim';

/** Tiền VND tối đa: số nguyên an toàn của JS (cột `bigint`, `database/transformers.ts`). */
const MAX_VND = Number.MAX_SAFE_INTEGER;

/**
 * Giá thuê tối thiểu của tin `RENT` (`RE.LISTING/API_Spec.md §1.1, §1.2` mục 2b, v2.2, BR-04). Tin `SALE`
 * không áp. Route 1 kiểm ở đây vì `listingType` có trong body; route 2 kiểm ở `ListingCommandService.update`
 * (cần loại tin đã lưu). `UpdateListingDto` không có `listingType` nên ràng buộc này luôn qua ở route 2.
 */
@ValidatorConstraint({ name: 'minRentPrice', async: false })
class MinRentPrice implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    const { listingType } = args.object as { listingType?: ListingType };
    return listingType !== 'RENT' || typeof value !== 'number' || value >= MIN_RENT_PRICE_VND;
  }

  defaultMessage(): string {
    return MIN_RENT_PRICE_MESSAGE;
  }
}

/**
 * Body của `POST /listings` (`RE.LISTING/API_Spec.md §1.1, §1.4`). Không có `ownerId`, `status`,
 * `approvalStatus`: chỉ tin `sub` trong JWT, trạng thái do service đặt. `listingType` mặc định `RENT`
 * (v2.0). Không có `depositAmountVnd` (v2.2): service tự tính cho tin `RENT`, gửi lên → `400` trường lạ.
 */
export class CreateListingDto {
  @ApiPropertyOptional({
    enum: LISTING_TYPES,
    default: 'RENT',
    description:
      'v2.0. RENT: cho thuê (nhận đặt cọc). SALE: cần bán (không có tiền cọc, không đặt cọc được). Không sửa được sau khi tạo',
  })
  @IsIn(LISTING_TYPES, { message: `listingType chỉ nhận: ${LISTING_TYPES.join(', ')}` })
  listingType: ListingType = 'RENT';

  @ApiProperty({ example: 'Phòng 25m2 gần ĐH Bách Khoa', minLength: 5, maxLength: 200 })
  @Transform(trim)
  @IsString()
  @Length(5, 200)
  title!: string;

  @ApiPropertyOptional({ maxLength: 5000 })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiProperty({ enum: PROPERTY_TYPES })
  @IsIn(PROPERTY_TYPES)
  propertyType!: PropertyType;

  @ApiProperty({
    type: 'integer',
    example: 3500000,
    description:
      'RENT: giá thuê tháng (VND), tối thiểu 500000; tiền cọc tự tính 10% (v2.2). SALE: giá bán (VND)',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_VND)
  @Validate(MinRentPrice)
  priceVnd!: number;

  @ApiProperty({
    type: 'number',
    example: 25.5,
    description: 'Diện tích (m²), tối đa 2 chữ số thập phân',
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(999999.99)
  areaM2!: number;

  @ApiPropertyOptional({
    type: 'integer',
    nullable: true,
    minimum: 0,
    maximum: MAX_ROOMS,
    example: 2,
    description:
      'v2.1. Số phòng ngủ (0 = studio). Không gửi hoặc null: chưa khai; route sửa gửi null để xóa',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_ROOMS)
  bedrooms?: number | null;

  @ApiPropertyOptional({
    type: 'integer',
    nullable: true,
    minimum: 0,
    maximum: MAX_ROOMS,
    example: 1,
    description: 'v2.1. Số phòng tắm. Không gửi hoặc null: chưa khai; route sửa gửi null để xóa',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_ROOMS)
  bathrooms?: number | null;

  @ApiProperty({ maxLength: 300 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  address!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Id tỉnh/thành lấy từ GET /cities (RE.LOCATION; v1.5 thay city dạng chuỗi)',
  })
  @IsUUID(undefined, { message: 'cityId phải là UUID' })
  cityId!: string;

  @ApiProperty({
    format: 'uuid',
    description:
      'Id quận/huyện lấy từ GET /districts?cityId=…; phải thuộc cityId (v1.5 thay district dạng chuỗi)',
  })
  @IsUUID(undefined, { message: 'districtId phải là UUID' })
  districtId!: string;

  @ApiPropertyOptional({ enum: AMENITIES, isArray: true, default: [] })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(AMENITIES.length)
  @IsIn(AMENITIES, { each: true, message: `amenities chỉ nhận: ${AMENITIES.join(', ')}` })
  amenities?: Amenity[];

  @ApiProperty({ type: 'number', example: 21.0054, minimum: -90, maximum: 90 })
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat!: number;

  @ApiProperty({ type: 'number', example: 105.8431, minimum: -180, maximum: 180 })
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng!: number;
}
