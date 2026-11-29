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
  ValidateIf,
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
import { trim } from './trim';

/** Tiền VND tối đa: số nguyên an toàn của JS (cột `bigint`, `database/transformers.ts`). */
const MAX_VND = Number.MAX_SAFE_INTEGER;

/**
 * Tin `SALE` không có tiền cọc (`RE.LISTING/API_Spec.md §1.1`, v2.0): có `depositAmountVnd` (kể cả `null`)
 * là lỗi ở chính trường đó. `UpdateListingDto` không có `listingType` nên ràng buộc này luôn qua; tin `SALE`
 * khi sửa do `ListingCommandService.update` chặn (cần loại tin đã lưu).
 */
@ValidatorConstraint({ name: 'noDepositForSale', async: false })
class NoDepositForSale implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    return (args.object as { listingType?: ListingType }).listingType !== 'SALE';
  }

  defaultMessage(): string {
    return 'Tin SALE (cần bán) không có depositAmountVnd';
  }
}

/** Kiểm `depositAmountVnd` khi tin cho thuê, hoặc khi tin `SALE` lại gửi trường này (để báo lỗi). */
const checksDeposit = (o: { listingType?: ListingType; depositAmountVnd?: unknown }): boolean =>
  o.listingType !== 'SALE' || o.depositAmountVnd !== undefined;

/**
 * Body của `POST /listings` (`RE.LISTING/API_Spec.md §1.1, §1.4`). Không có `ownerId`, `status`,
 * `approvalStatus`: chỉ tin `sub` trong JWT, trạng thái do service đặt. `listingType` mặc định `RENT`
 * (v2.0).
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
    description: 'RENT: giá thuê tháng (VND); SALE: giá bán (VND)',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_VND)
  priceVnd!: number;

  @ApiPropertyOptional({
    type: 'integer',
    example: 3500000,
    description: 'Tiền cọc (VND, BR-04). Bắt buộc khi RENT; không gửi khi SALE (v2.0)',
  })
  @ValidateIf(checksDeposit)
  @IsInt()
  @Min(1)
  @Max(MAX_VND)
  @Validate(NoDepositForSale)
  depositAmountVnd?: number;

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
