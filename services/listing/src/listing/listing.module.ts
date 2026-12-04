import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EnvVars } from '../config/env.validation';
import { FavoritesController } from './controllers/favorites.controller';
import { ListingsAdminController } from './controllers/listings.admin.controller';
import { ListingsController } from './controllers/listings.controller';
import { ListingsInternalController } from './controllers/listings.internal.controller';
import { LocationsController } from './controllers/locations.controller';
import { OwnersInternalController } from './controllers/owners.internal.controller';
import { City } from './entities/city.entity';
import { District } from './entities/district.entity';
import { ListingImage } from './entities/listing-image.entity';
import { Listing } from './entities/listing.entity';
import { HOLD_RELEASE_CONFIG, HoldReleaseConfig, HoldReleaseJob } from './jobs/hold-release.job';
import { FavoritesService } from './services/favorites.service';
import { ListingCommandService } from './services/listing-command.service';
import { ListingHoldService } from './services/listing-hold.service';
import { OwnerRestrictionService } from './services/owner-restriction.service';
import { ListingImageService } from './services/listing-image.service';
import { ListingQueryService } from './services/listing-query.service';
import { ListingReviewService } from './services/listing-review.service';
import { ListingPresenter } from './services/listing.presenter';
import { LocationQueryService } from './services/location-query.service';

/**
 * Nghiệp vụ của listing-service (ADR-0010: sản phẩm và tin đăng là một bản ghi). Chỉ được nạp khi có
 * DB và S3 (xem app.module.ts và isListingEnabled()). Listing không phát, không nghe sự kiện.
 *
 * T2.3: tìm kiếm PostGIS và `snapshot` ở `ListingQueryService`, `ListingHoldService` (giữ chỗ, đổi trạng
 * thái theo đơn) và `ListingsInternalController` (/internal/listings/*, chỉ rental gọi).
 *
 * T2.6: danh mục tỉnh/thành, quận/huyện (`RE.LOCATION`): `LocationsController` (/cities, /districts,
 * công khai) và `LocationQueryService` (cũng dùng để kiểm cặp `cityId`/`districtId` khi tạo, sửa tin).
 *
 * T2.9 (C28): `HoldReleaseJob` nhả tin `HELD` mồ côi quá `held_until` + khoảng đệm (`RE.LISTING/API_Spec.md §2.3`).
 */
@Module({
  imports: [
    ScheduleModule.forRoot(),
    TypeOrmModule.forFeature([Listing, ListingImage, City, District]),
  ],
  controllers: [
    ListingsController,
    ListingsAdminController,
    ListingsInternalController,
    OwnersInternalController,
    LocationsController,
    FavoritesController,
  ],
  providers: [
    ListingPresenter,
    ListingCommandService,
    ListingQueryService,
    ListingReviewService,
    ListingImageService,
    ListingHoldService,
    LocationQueryService,
    FavoritesService,
    OwnerRestrictionService,
    HoldReleaseJob,
    {
      provide: HOLD_RELEASE_CONFIG,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvVars, true>): HoldReleaseConfig => ({
        intervalMs: config.get('LISTING_HOLD_RELEASE_INTERVAL_MS', { infer: true }),
        graceSeconds: config.get('LISTING_HOLD_RELEASE_GRACE_SECONDS', { infer: true }),
      }),
    },
  ],
})
export class ListingModule {}
