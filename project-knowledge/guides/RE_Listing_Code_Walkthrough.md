# Giải thích code — Listing (`services/listing`)

> Đọc khi: cần hiểu code listing để sửa tiếp (thêm bộ lọc, đổi trạng thái giữ chỗ, danh mục địa giới), review, hoặc chuẩn bị vấn đáp.

| | |
|---|---|
| **Chủ sở hữu / Cập nhật** | hoang.lv — 2026-12-02 (T1.7: tiền cọc tự tính 10% giá thuê; T2.9: `HoldReleaseJob` nhả giữ chỗ mồ côi, C28; T2.11: danh sách tin cho quản trị viên, C48); Đỗ Trung Thành — 2026-12-04 (RE.LISTING v2.5: cặp `RENTED → AVAILABLE` khi người thuê trả phòng) |
| **Thành phần** | `services/listing/` (cổng 3002, `listing_db` PostGIS, bucket `listing-images`) |
| **Task** | T2.2 (CRUD, duyệt, ảnh), T2.3 (tìm kiếm PostGIS, `/internal/*`, giữ chỗ), T2.4 (seed 30 tin) và T2.6 (danh mục tỉnh/quận, tin dùng `cityId`/`districtId`), T2.7 (loại tin `RENT`/`SALE`, tin cần bán không có cọc), T2.8 (`bedrooms`, `bathrooms`, lọc tối thiểu), T2.9 (job nhả giữ chỗ mồ côi, C28), T2.11 (route 13 danh sách tin cho quản trị viên, C48) — `implementation/PHASE-2.md`; T1.4 (S3 trên Cloudflare R2, bỏ tạo bucket lúc khởi động), T1.7 (tiền cọc tự tính, C33) — `PHASE-1.md` |
| **Thiết kế** | `design/LISTING/RE.LISTING/` v2.4, `design/LISTING/RE.LOCATION/` v1.0, ADR-0010, ADR-0015 (Proposed), ADR-0016; `design/SHARED/RE.SERVICE_TEMPLATE/` v2.2 |
| **Commit / PR** | T2.2: PR #19. T2.3: PR #21. T2.4: PR #23. T2.6: PR #33. T2.7: PR #37. T2.8: PR #38. T1.7: PR #41. T2.9: nhánh `feature/T2.9-release-expired-holds`. T2.11: chưa có PR (nhánh `feature/T2.11-admin-listing-list`) |

## 1. Luồng chung

Chủ trọ gọi gateway (8080) với JWT. Gateway kiểm chữ ký và vai trò thô theo `routes.ts`, rồi chuyển cho listing. Listing kiểm lại JWT bằng khóa công khai (`JwtAuthGuard`, `@Roles`), kiểm **chủ sở hữu** bằng `sub` (không bao giờ từ body, BR-03), rồi ghi bằng **một câu SQL có điều kiện**. Ảnh đi thẳng từ trình duyệt lên S3 bằng presigned PUT; listing chỉ cấp URL và kiểm lại bằng `HeadObject`. Sản phẩm và tin đăng là một bản ghi `listings` (ADR-0010). Listing không phát và không nghe sự kiện, không gọi service khác. Từ T2.9 listing có một công việc nền: `HoldReleaseJob` mỗi phút nhả tin `HELD` mồ côi (rental không có đơn) đã quá `held_until` hơn 5 phút (C28). Từ T2.7 mỗi tin có `listingType`: `RENT` (cho thuê, như trước) hoặc `SALE` (cần bán): tin `SALE` đi cùng luồng tạo/duyệt/ảnh/tìm kiếm nhưng không có tiền cọc và giữ chỗ luôn `409`, nên không bao giờ có đơn đặt cọc. Từ T2.11 quản trị viên có hàng chờ duyệt: `GET /admin/listings` (route 13) trả tin của mọi chủ trọ kèm trạng thái duyệt, lọc `approvalStatus`, tin chờ duyệt cũ nhất trước. Từ T1.7 chủ trọ **không nhập** tiền cọc: listing tự tính `depositOf(priceVnd)` = 10% giá thuê (làm tròn tới 1.000 đ) khi tạo tin `RENT` và mỗi lần sửa giá, ghi cùng câu `INSERT`/`UPDATE`; body có `depositAmountVnd` → `400` trường lạ; giá thuê tin `RENT` ≥ 500.000 đ.

Hai luồng thêm ở T2.3. **Tìm kiếm** (`GET /listings`, công khai): `SearchListingsQuery` kiểm tham số, `buildSearchSql` dựng hai câu `count` và `data` dùng chung một `WHERE`, `ST_DWithin` trên `geography` dùng index GiST, ảnh bìa lấy bằng `LEFT JOIN LATERAL` trong cùng câu `data` (2 truy vấn, không tăng theo số tin). **API nội bộ** (`/internal/listings/*`, chỉ rental gọi qua mạng Docker, gateway trả 404 từ ngoài): bản chụp, giữ chỗ, đổi trạng thái theo đơn; quyết định "còn trống hay không" nằm ở một câu `UPDATE ... WHERE` (BR-05, BR-06).

```mermaid
sequenceDiagram
    participant C as Chủ trọ
    participant L as listing
    participant DB as listing_db
    participant S3 as S3 (Cloudflare R2)
    participant A as Quản trị viên
    C->>L: POST /listings
    L->>DB: INSERT ... (PENDING_REVIEW, AVAILABLE)
    C->>L: POST /listings/:id/images/upload-url
    L-->>C: presigned PUT, key do service đặt
    C->>S3: PUT ảnh
    C->>L: POST /listings/:id/images { key }
    L->>S3: HeadObject (kích thước, loại)
    L->>DB: khóa tin, đếm, INSERT ảnh (tin APPROVED/REJECTED về PENDING_REVIEW)
    A->>L: POST /admin/listings/:id/approve
    L->>DB: UPDATE ... WHERE approval_status = 'PENDING_REVIEW'
    C->>L: GET /listings/:id (công khai, chỉ tin APPROVED)
```

**Danh mục địa giới** (T2.6, `RE.LOCATION`): hai bảng chỉ đọc `cities`, `districts` (5 tỉnh, 80 quận/huyện theo địa giới trước 1/7/2025, ADR-0015) nạp trong migration. Form tạo tin gọi `GET /cities` rồi `GET /districts?cityId=` (công khai) để chọn, rồi gửi `cityId`, `districtId`. `ListingCommandService` kiểm quận thuộc tỉnh bằng `LocationQueryService.isDistrictInCity` (sai → `400 VALIDATION_FAILED`, `details` ở `districtId`). `listings` chỉ lưu id; tên tỉnh, quận trong mọi response lấy bằng truy vấn con theo PK nằm ngay trong danh sách cột (`locationColumns`), nên không thêm lượt truy vấn.

```mermaid
sequenceDiagram
    participant C as Chủ trọ (form)
    participant L as listing
    participant DB as listing_db
    C->>L: GET /cities?pageSize=50
    L->>DB: SELECT cities ORDER BY sort_order, id
    C->>L: GET /districts?cityId=…&pageSize=50
    L->>DB: SELECT districts WHERE city_id
    C->>L: POST /listings { …, cityId, districtId }
    L->>DB: SELECT 1 FROM districts WHERE id AND city_id
    L->>DB: INSERT (city_id, district_id) RETURNING …, tên qua truy vấn con
    L-->>C: 201 { cityId, city, districtId, district, … }
```

Giữ chỗ khi hai người cùng đặt cọc (T2.3, `Processing_Flow §3`):

```mermaid
sequenceDiagram
    participant R1 as rental (đơn A)
    participant R2 as rental (đơn B)
    participant L as listing
    participant DB as listing_db
    R1->>L: POST /internal/listings/x/holds { depositId: A, heldUntil }
    R2->>L: POST /internal/listings/x/holds { depositId: B, heldUntil }
    L->>DB: UPDATE ... SET status='HELD' WHERE status='AVAILABLE' OR (HELD AND held_until < now())
    DB-->>L: A: 1 dòng
    DB-->>L: B: 0 dòng (chờ khóa dòng, đánh giá lại WHERE)
    L-->>R1: 200 HELD
    L->>DB: B: SELECT lại (1 truy vấn) để chọn 404 / 200 / 409
    L-->>R2: 409 LISTING_NOT_AVAILABLE
```

## 2. Cây thư mục

```text
services/listing/
├─ src/
│  ├─ app.module.ts, app.setup.ts, main.ts, swagger.setup.ts   # chép từ template, app.module nạp ListingModule
│  ├─ common/ config/ health/ database/ storage/ messaging/ redis/   # chép nguyên từ template (ADR-0014)
│  ├─ config/ (env.validation, env.bootstrap, feature-flags)    # thêm LISTING_IMAGE_*, isListingEnabled()
│  ├─ database/migrations/ 1733000000000-create-listings.ts, 1733100000000-add-listing-search-indexes.ts,
│  │                       1733200000000-create-locations.ts, 1733300000000-listings-location-ids.ts,  # T2.6
│  │                       1733400000000-listings-listing-type.ts (T2.7), 1733500000000-listings-rooms.ts (T2.8),
│  │                       1733600000000-listings-deposit-ten-percent.ts (T1.7), 1733700000000-listings-held-until-index.ts (T2.9)
│  └─ listing/
│     ├─ listing.module.ts
│     ├─ config/listing.env.ts (+ spec)
│     ├─ controllers/ listings, listings.admin, listings.internal, locations (T2.6)
│     ├─ services/ listing-command, listing-review, listing-image, listing-query, listing-hold,
│     │            listing.presenter, listing-edit.rules, listing-image.rules, listing-hold.rules,
│     │            listing-search.sql, listing.sql, location-query (T2.6), listing-deposit.rules (T1.7)
│     ├─ jobs/ interval-job (chép từ rental), hold-release (T2.9)
│     ├─ dto/ (search-listings.query, listing-summary.dto, internal-listing.dto, city, district, list-districts.query, ...)
│     ├─ entities/ (listing, listing-image, city, district) errors/
│     └─ seed/ seed-listings.data.ts, seed-listings.ts (+ spec)     # T2.4: 30 tin Hà Nội
│  └─ scripts/ export-openapi.ts, seed-listings.ts              # `pnpm openapi:export`, `pnpm seed:listings`
├─ test/ (template + listing-crud, listing-search, listing-internal, seed-listings, location, listing-location-migration, listing-type-migration, listing-rooms-migration, listing-deposit-migration (T1.7), listing-hold-release (T2.9) .infra-spec.ts + helpers/listing-fixtures.ts)
├─ Dockerfile, package.json, .env.example
```

## 3. Chức năng từng file

Phần chép nguyên từ `_template-nest` (`common/`, `health/`, `redis/`, `messaging/`, `Dockerfile`, `test/*` còn lại) xem `RE.SERVICE_TEMPLATE`, không lặp ở đây. Riêng `src/storage/storage.service.ts` là bản template v2.2: có `headObject`, **không** tạo bucket lúc khởi động (bucket `listing-images` tạo sẵn trên R2, ADR-0016); health `s3` = `HeadBucket listing-images`.

| File | Làm gì | Gọi tới / được gọi bởi | Ghi chú |
|---|---|---|---|
| `src/app.module.ts` | Nạp `ListingModule` khi đủ DB + S3 | `feature-flags.ts#isListingEnabled` | Bỏ `ExampleModule` |
| `src/config/env.validation.ts` | Thêm `LISTING_IMAGE_MAX_BYTES` (5 MB), `LISTING_IMAGE_MAX_COUNT` (10), `LISTING_IMAGE_TYPES` | `ListingImageService` | Mặc định theo `API_Spec §5` |
| `src/config/env.bootstrap.ts` | Gọi `checkListingEnv` khi khởi động (bỏ qua `NODE_ENV=test`) | `main.ts` | Giống cách identity gắn `identity.env.ts` |
| `src/config/feature-flags.ts` | `isListingEnabled()` = DB + S3 | `app.module.ts` | Không cần Redis, RabbitMQ |
| `src/listing/config/listing.env.ts` | Biến bắt buộc: DB, S3, `S3_BUCKETS` có `listing-images`, JWT public key + issuer | `env.bootstrap.ts` | Không in giá trị biến sai |
| `src/database/migrations/1733000000000-create-listings.ts` | `listings`, `listing_images`, CHECK, GiST `ix_listings_location`, `ix_listing_images_listing` | `pnpm migration:run` | Không `CREATE EXTENSION` (`listing_user` không phải superuser; init script đã bật) |
| `src/listing/entities/listing.enums.ts` | Hằng `PROPERTY_TYPES`, `LISTING_STATUSES`, `APPROVAL_STATUSES`, 11 `AMENITIES` | DTO, entity | Một nguồn cho DTO và CHECK |
| `src/listing/entities/listing.entity.ts`, `listing-image.entity.ts` | Khai báo cột (`location` là `geography`, `select: false`; T2.6: `cityId`, `districtId` thay `city`, `district`) | `TypeOrmModule.forFeature` | Truy vấn dùng SQL, không dùng repository |
| `src/listing/errors/listing.errors.ts` | 8 mã `LISTING_*` và hàm dựng `AppException` | Các service | Khớp `API_Spec §4` |
| `src/listing/dto/*.dto.ts`, `list-mine.query.ts`, `list-admin-listings.query.ts` (T2.11), `trim.ts` | Validate body, query, hình dạng response | Controller | `UpdateListingDto = PartialType(Create)`, `lat`/`lng` đi cùng nhau; T2.6: `cityId`, `districtId` (`@IsUUID`) thay chuỗi, đi cùng nhau khi sửa; `ListingDto`/`ListingSummaryDto` có cả id và tên |
| `src/listing/services/listing.sql.ts` | `listingColumns(alias)`, `locationColumns(alias)` (T2.6: `cityId`, `districtId` + tên bằng truy vấn con theo PK), `pointSql`, `rowsOf`, `isUniqueViolation` | Mọi service, `listing-search.sql.ts` | `rowsOf`: TypeORM trả `[dòng, số dòng]` cho `UPDATE ... RETURNING`. Truy vấn con dùng được trong `RETURNING` |
| `src/listing/services/listing.presenter.ts` | `ListingRow` → `ListingDto`, một truy vấn ảnh cho cả trang, presign GET; T2.3: `presentSummaries` (`SearchRow` → `ListingSummaryDto`, không truy vấn, chỉ ký URL ảnh bìa) | Command, Review, Query, Image | Không truy vấn trong vòng lặp |
| `src/listing/services/listing-edit.rules.ts` | Hàm thuần: `classifyEdit`, `resubmits` (bảng duyệt lại §1.1). T2.6: trường hiển thị `cityId`, `districtId` thay `city`, `district` | `ListingCommandService` | Có spec 26 ca |
| `src/listing/services/listing-image.rules.ts` | Hàm thuần: `buildImageKey`, `isKeyOfListing`, `checkUploadedImage` | `ListingImageService` | Có spec |
| `src/listing/services/listing-command.service.ts` | `create`, `update`, `hide`, `unhide`, `softDelete`. T2.6: kiểm cặp `cityId`/`districtId` (route 1 trước `INSERT`; route 2 sau `lockOwned`, tức sau 404/403) → `districtNotInCity()` | `ListingsController`, `LocationQueryService` | `UPDATE ... WHERE <trạng thái mong đợi>`; 0 dòng thì đọc lại chọn 404/403/409 |
| `src/listing/services/listing-review.service.ts` | `approve`, `reject` | `ListingsAdminController` | `WHERE approval_status = 'PENDING_REVIEW'` |
| `src/listing/services/listing-image.service.ts` | `createUploadUrl`, `confirm` | `ListingsController` | `HeadObject` ngoài transaction; khóa dòng rồi mới đếm |
| `src/listing/services/listing-query.service.ts` | `findPublic` (route 12), `findMine` (route 6); T2.3: `search` (route 11), `snapshot` (API nội bộ a); T2.11: `findForAdmin` (route 13) | `ListingsController`, `ListingsInternalController`, `ListingsAdminController` | `search`: đếm trước, `total = 0` thì bỏ truy vấn data (1 truy vấn). `snapshot` không lọc `approval_status` (rental tự xử lý), chỉ loại tin đã xóa |
| `src/database/migrations/1733100000000-add-listing-search-indexes.ts` | T2.3: GIN `ix_listings_amenities`, `ix_listings_created (created_at DESC, id DESC) WHERE deleted_at IS NULL`, `ix_listings_area` | `pnpm migration:run` | Không sửa migration T2.2 đã merge. NFR §1: MUST có index cho cột lọc, sắp xếp |
| `src/listing/dto/search-listings.query.ts` | Query route 11 (kế thừa `PageQueryDto`): ép kiểu, CSV `amenities`, kiểm chéo `lat`/`lng`/`radiusKm`/`sort=distance`, `minX ≤ maxX`; T2.6: `cityId`, `districtId` (UUID) thay `district` | `ListingsController.search` | `lat`/`lng` chỉ dùng `@ValidateIf` (không `@IsOptional`: hai decorator này AND với nhau nên thiếu một trong hai sẽ không báo lỗi). Có spec 37 ca |
| `src/listing/dto/listing-summary.dto.ts` | `ListingSummaryDto`: bản gọn cho trang kết quả (`coverImageUrl`, `distanceM`), không `description`, `images[]`, `approvalStatus` | `ListingPresenter.presentSummaries` | `API_Spec §1.4` v1.4 |
| `src/listing/dto/internal-listing.dto.ts` | Body `HoldListingDto`, `ChangeStatusDto` và kiểu response của 3 API nội bộ | `ListingsInternalController` | `heldUntil` bắt buộc có múi giờ, không kiểm "tương lai" (chốt 2026-11-20) |
| `src/listing/services/listing-search.sql.ts` | Hàm thuần `buildSearchSql(query)` → `{ countSql, countParams, dataSql, dataParams }`; T2.6: lọc `l.city_id`, `l.district_id`, cột tên qua `locationColumns` | `ListingQueryService.search` | Mọi giá trị là tham số `$n`; count và data cùng `WHERE`; mỗi câu chỉ có tham số nó dùng (pg báo lỗi nếu thừa). Có spec 21 ca |
| `src/listing/services/listing-hold.rules.ts` | Hàm thuần: `STATUS_TRANSITIONS` (5 cặp §2.2; v2.5 thêm `RENTED → AVAILABLE` cho trả phòng, cùng điều kiện `held_by_deposit_id = depositId`), `sourcesFor`, `decideWhenNoMatch` (`IDEMPOTENT` / `CONFLICT`) | `ListingHoldService` | Có spec 30 ca |
| `src/listing/services/listing-hold.service.ts` | `hold` (§2.1) và `changeStatus` (§2.2): mỗi cái một `UPDATE ... WHERE`, 0 dòng thì đọc lại đúng một lần | `ListingsInternalController` | Không transaction nhiều câu, không khóa ứng dụng, không gọi service khác |
| `src/listing/controllers/listings.controller.ts` | Route 1–8, 11, 12 và `mine` | | `mine` khai báo trước `:id`; `confirmImage` đặt `201` hoặc `200` bằng `@Res({ passthrough })`; route 11 là `@Public()` |
| `src/listing/controllers/listings.internal.controller.ts` | `GET :id`, `POST :id/holds`, `PUT :id/status` dưới `/internal/listings` | rental (S1) | `@InternalApi('rental')` (T1.6, ADR-0017: chỉ rental, header `X-Internal-Token`) + `@ApiExcludeController()`: không lộ ở Swagger, không có prefix `/api/v1` |
| `src/listing/controllers/listings.admin.controller.ts` | Route 9–10, `@Roles('ADMIN')`; T2.11: route 13 `GET /admin/listings` | `ListingReviewService`, `ListingQueryService.findForAdmin` | `@Roles('ADMIN')` ở mức class nên route mới tự có kiểm vai trò; gateway dòng 6 đã định tuyến `/api/v1/admin/listings/*` |
| `src/listing/dto/list-admin-listings.query.ts` (+ spec, T2.11) | `ListAdminListingsQuery`: `PageQueryDto` + `approvalStatus?` (`@IsIn(APPROVAL_STATUSES)`) | Route 13 | Test 55: giá trị lạ, chữ thường, `pageSize` 51, tham số lạ → lỗi đúng trường |
| `src/listing/listing.module.ts` | Ghép controller, service; T2.6 thêm `LocationsController`, `LocationQueryService`, entity `City`, `District` | `app.module.ts` | |
| `src/database/migrations/1733200000000-create-locations.ts` | T2.6: `cities`, `districts` (UNIQUE `(city_id, name)`, FK, `ix_cities_sort`, `ix_districts_city`) và nạp 5 tỉnh, 80 quận/huyện bằng hai `INSERT ... unnest` | `pnpm migration:run` | Comment ghi nguồn đối chiếu (QĐ 790/QĐ-TTg, QĐ 586/QĐ-TTg) |
| `src/database/migrations/1733300000000-listings-location-ids.ts` | T2.6: thêm `city_id`, `district_id` + FK, ánh xạ theo tên, xóa cứng tin (và ảnh) không ánh xạ được (`RAISE NOTICE` số lượng), `NOT NULL`, bỏ cột chuỗi, `ix_listings_search` trên `district_id`, thêm `ix_listings_city` | `pnpm migration:run` | `down` khôi phục cột chuỗi cho tin còn lại, không khôi phục tin đã xóa |
| `src/listing/entities/city.entity.ts`, `district.entity.ts` | T2.6: khai báo cột danh mục, không `@ManyToOne` | `LocationQueryService` | |
| `src/listing/dto/city.dto.ts`, `district.dto.ts`, `list-districts.query.ts` | T2.6: `CityDto {id,name}`, `DistrictDto {id,cityId,name}`, query `cityId` (UUID) + `PageQueryDto` | `LocationsController` | Spec `list-districts.query.spec.ts` 7 ca |
| `src/listing/services/location-query.service.ts` | T2.6: `listCities`, `listDistricts` (`findAndCount`, `sort_order, id`), `isDistrictInCity` (một câu theo PK) | `LocationsController`, `ListingCommandService` | `cityId` không có → danh sách rỗng |
| `src/listing/controllers/locations.controller.ts` | T2.6: `GET /cities`, `GET /districts` (`@Public()`) | Gateway dòng 6a | |
| `services/api-gateway/src/gateway/routes.ts` (+ `routes.spec.ts`, `route-resolver.spec.ts`) | T2.6: hai dòng `GET` mức `public` tới listing | `RouteResolver` | Danh sách route không cần token cập nhật theo `RE.GATEWAY` v1.4 |
| `test/setup-infra-env.ts` | Dùng `listing_db`, schema test, `search_path` có `public` | `jest-infra.json` | Cần `public` để thấy kiểu `geography` |
| `test/listing-crud.infra-spec.ts` | 38 ca với Postgres + S3 thật: test 1, 2, 3, 12–17, số truy vấn. T1.4: S3 là R2 (`listing-images`), cấu hình lấy bằng `s3TestEnv` từ `.env` gốc; thiếu thì khối ảnh và khối đo số truy vấn `describe.skip`, phần còn lại vẫn chạy | `pnpm test:infra` | Ảnh thử xóa ở `afterAll` theo `uploadedKeys` |
| T2.11 ở test | `listing-query.service.spec.ts`: 4 ca `findForAdmin` (không lọc → `DESC`, `PENDING_REVIEW` → `ASC` + tham số, `APPROVED`/`REJECTED` → `DESC`, tổng 0 → 1 truy vấn). `listing-crud.infra-spec.ts` khối v2.4: test 56–58 (so trang với SQL đối chiếu vì schema dùng chung, `created_at` đặt bằng SQL để thứ tự xác định, `401`/`403`/`400`, đúng 3 truy vấn không tính câu quét outbox) | `pnpm test`, `pnpm test:infra` | |
| `test/helpers/infra.ts#s3TestEnv` (T1.4, chép từ template) | Đọc `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_TEST_BUCKET` từ `.env` gốc; thiếu một biến → `null` để test cần S3 bỏ qua | `listing-crud.infra-spec.ts`, `storage.infra-spec.ts` | `listing-search`, `listing-internal`, `location` dùng giá trị S3 giả `http://s3.invalid` vì không gọi S3 |
| `test/listing-search.infra-spec.ts` | Test 4, 18, 19, số truy vấn: 9 tin tọa độ thật ở Hà Nội, khoảng cách đối chứng bằng haversine (độc lập với PostGIS), kiểm 4 index có trong catalog, `EXPLAIN` dùng `ix_listings_location` trên ~5.000 tin ngẫu nhiên đã `ANALYZE` | `pnpm test:infra` | Seed thật là T2.4 nên dùng fixture; T2.4 chạy lại `EXPLAIN` trên seed |
| `test/listing-internal.infra-spec.ts` | Test 5–11, 20, 21: kể cả 50 lời giữ chỗ đồng thời (đúng một `200`, `version = 1`), mọi response khớp `listing-internal.v1.yaml` | `pnpm test:infra` | Đã thử đột biến: bỏ điều kiện `held_until < now()` thì 4 ca fail, test 7 nhận 50 lần `200` |
| `test/helpers/listing-fixtures.ts` | `insertListing` (dựng tin bằng SQL, đặt được `status`, `held_*`), `haversineM`. T2.6: nhận TÊN tỉnh/quận, tra ra id bằng truy vấn con | Các infra-spec | API không cho đặt các trường này |
| `src/listing/seed/seed-listings.data.ts` | T2.4: `SEED_LISTINGS` (30 tin, id `c0000000-…-0000000000NN`), `SEED_OWNER_IDS` (3 chủ trọ seed). Tọa độ thật ở Hà Nội; cơ cấu theo khoảng cách tới (21.00, 105.84) ghi ở đầu file | `seed-listings.ts`, test | `ownerId` lặp id của `identity/seed/seed-users.data.ts` (không import code service khác) |
| `src/listing/seed/seed-listings.ts` | `seedListings(dataSource)`: một transaction, mỗi tin `INSERT ... ON CONFLICT (id) DO NOTHING`, `ST_MakePoint(lng, lat)`; trả `{ created, existing }`. T2.6: `city_id`, `district_id` tra từ tên bằng truy vấn con; tên lạ → lỗi `NOT NULL`, hoàn tác | `scripts/seed-listings.ts`, infra-spec | Không ghi đè tin đã sửa; `created_at` lệch 1 giờ/tin; `reviewed_by` để `NULL` |
| `src/listing/seed/seed-listings.spec.ts` | 15 ca không cần DB: 30 tin, id, enum, giới hạn trường, giá ≥ 500.000 đ và không khai cọc (T1.7; trước: `0 < cọc ≤ giá`), tọa độ, cơ cấu trạng thái, phân bố theo haversine (≥ 10 tin trong 2 km, 2–3 tin ở 2,1–3 km, có `PENDING_REVIEW` và `HIDDEN` trong 2 km, không tin sát ranh 2 và 3 km) | `pnpm test` | Khóa các con số trong `RE_Docker_Local_Guide.md §5` |
| `src/scripts/seed-listings.ts` | CLI `pnpm seed:listings`: nạp `.env`, mở `DataSource` riêng, gọi `seedListings`; không khởi động Nest | `package.json` | Giống `seed-admin.ts` của identity |
| `test/seed-listings.infra-spec.ts` | 11 ca (T2.6 thêm: id trỏ đúng danh mục, tên lạ thì hoàn tác) với Postgres + PostGIS thật: tạo 30 đúng cột, chạy lại, không ghi đè tin đã sửa, 5 lần đồng thời, route 11 trên seed (2 km đúng tập, 3 km thêm đúng 2,1–3 km, tổng 25), in `EXPLAIN` | `pnpm test:infra` | Dùng lại `buildSearchSql` thật |
| `test/location.infra-spec.ts` | T2.6: `RE.LOCATION` test 1–6, 8, 9 (13 ca): dữ liệu migration (số theo tỉnh, NFC, mọi tên seed có trong danh mục), hai route qua HTTP không token, `isDistrictInCity`, số truy vấn | `pnpm test:infra` | Danh sách mong đợi viết lại độc lập trong test |
| `test/listing-location-migration.infra-spec.ts` | T2.6: `RE.LISTING` test 25 + `RE.LOCATION` test 7: chạy migration tới trước v1.5, chèn tin kiểu cũ (khớp, tỉnh ngoài danh mục có ảnh, quận sai tỉnh, đã xóa mềm, thiếu tên), chạy v1.5, kiểm, `down` hai lần, `up` lại | `pnpm test:infra` | Đã thử đột biến: bỏ bước xóa thì migration lỗi `NOT NULL`, test fail |
| `src/database/migrations/1733400000000-listings-listing-type.ts` | T2.7: cột `listing_type` (mặc định `RENT`, CHECK), cọc cho phép `NULL` với `CK_listings_deposit_by_type` (`RENT` cọc > 0, `SALE` không cọc), `ix_listings_type`; `down` xóa cứng tin `SALE` cùng ảnh | `pnpm migration:run` | `RE.LISTING §6.2` |
| T2.7 ở các file đã có | `listing.enums.ts` thêm `LISTING_TYPES`; `create-listing.dto.ts` `listingType = 'RENT'` mặc định, `depositAmountVnd` `@ValidateIf(checksDeposit)` + ràng buộc `NoDepositForSale`; `update-listing.dto.ts` = `PartialType(OmitType(Create, ['listingType']))`; `listing.sql.ts`, `listing-search.sql.ts`, DTO response, snapshot thêm `listingType`, cọc nullable; `search-listings.query.ts` lọc `listingType`; `listing-command.service.ts` ghi `listing_type`, cọc `NULL` khi `SALE`, `update` chặn cọc trên tin `SALE` sau `lockOwned`; `listing-hold.service.ts` thêm `listing_type = 'RENT'` | Controller, rental | Test 27–33 |
| `test/listing-type-migration.infra-spec.ts` | T2.7: test 34 — chạy tới trước v2.0, chèn tin kiểu cũ, chạy v2.0 (tin cũ `RENT` giữ cọc, CHECK, index), `down` (xóa tin `SALE` + ảnh, `NOT NULL` lại), `up` lại | `pnpm test:infra` | `listing-location-migration` đổi sang chỉ chạy tới v1.5 |
| `services/rental/src/rental/clients/listing.client.ts`, `services/deposit-saga.service.ts` | T2.7 (`RE.DEPOSIT_SAGA` v1.5): `ListingSnapshot` có `listingType`, cọc nullable; bước 3 từ chối tin `SALE` hoặc cọc `null` → `409 LISTING_NOT_AVAILABLE`, không gọi `hold` | `DepositSagaService.start` | Test 19 rental |
| `src/database/migrations/1733500000000-listings-rooms.ts` | T2.8: `bedrooms`, `bathrooms` `smallint` cho phép `NULL` (tin cũ "chưa khai"), CHECK `0..50`, `ix_listings_bedrooms`, `ix_listings_bathrooms`; `down` bỏ cột | `pnpm migration:run` | `RE.LISTING §6.3` |
| T2.8 ở các file đã có | `listing.enums.ts` `MAX_ROOMS = 50`; `create-listing.dto.ts` hai trường `@IsOptional @IsInt @Min(0) @Max(MAX_ROOMS)` (route 2 nhận qua `PartialType`, `null` = xóa); `listing.sql.ts`, `listing-search.sql.ts`, `ListingDto`, `ListingSummaryDto` thêm hai cột; `search-listings.query.ts` `minBedrooms`, `minBathrooms` (`>=`); `listing-command.service.ts` `INSERT` `$15`, `$16`, `COLUMN_OF`; `listing-edit.rules.ts` hai trường ngoài `DISPLAY_FIELDS` | Controller | Test 35–38 |
| `test/listing-rooms-migration.infra-spec.ts` | T2.8: test 39 — tới trước v2.1, tin cũ, chạy v2.1 (`NULL`, CHECK, index), `down`, `up` lại | `pnpm test:infra` | `listing-type-migration` đổi sang chỉ chạy tới v2.0 |
| `src/listing/services/listing-deposit.rules.ts` (+ spec) | T1.7: `depositOf(priceVnd)` = `Math.round(priceVnd / 10_000) * 1_000`; `MIN_RENT_PRICE_VND = 500_000`; `MIN_RENT_PRICE_MESSAGE`. Spec test 40: các mốc 500 000, 2 344 999, 2 345 000, 3 500 000, `MAX_SAFE_INTEGER` | `create-listing.dto.ts`, `listing-command.service.ts`, `seed-listings.ts`, fixture test | Hàm thuần, một nguồn cho DTO, service, seed; cùng mẫu `refund-amount.ts` của payment (không import chéo) |
| `src/database/migrations/1733600000000-listings-deposit-ten-percent.ts` | T1.7 (`RE.LISTING §6.4`): có tin `RENT` (kể cả xóa mềm) giá < 500 000 → `throw` kèm số tin, tối đa 10 id; tính lại cọc mọi tin `RENT` bằng `ROUND(price_vnd / 10000.0) * 1000` trong khối `DO` (`RAISE NOTICE` số tin), không đổi `updated_at`, `version`; CHECK `CK_listings_rent_min_price`. `down` chỉ bỏ CHECK | `pnpm migration:run` | Một transaction: lỗi bước 1 thì không ghi gì |
| T1.7 ở các file đã có | `create-listing.dto.ts`: bỏ `depositAmountVnd`, `NoDepositForSale`, `checksDeposit`; `priceVnd` thêm `@Validate(MinRentPrice)` (chỉ khi `listingType = RENT`). `update-listing.dto.ts` không sửa (thừa hưởng qua `PartialType`). `listing-command.service.ts`: `create` ghi `depositOf`; `update` kiểm mục 2b (`rentPriceTooLow`, sau `404`/`403`, trước 2a) trên dòng đã khóa, đổi giá tin `RENT` thì thêm `deposit_amount_vnd = $n` vào cùng `UPDATE`; `COLUMN_OF`, `toEditable` bỏ cọc. `listing-edit.rules.ts`: `EditableFields` bỏ `depositAmountVnd`. Seed: 30 tin bỏ cọc, `seed-listings.ts` ghi `depositOf(l.priceVnd)` | Route 1, 2, `pnpm seed:listings` | Số truy vấn không đổi (đo: tạo 3, sửa 3–4) |
| `test/listing-deposit-migration.infra-spec.ts` | T1.7 test 46: chạy tới trước v2.2, chèn tin `RENT` (cọc sai, giá `.5`, xóa mềm) và `SALE`; chạy v2.2 → cọc đúng, `SALE` `NULL`, `updated_at`/`version` giữ, CHECK chặn 499 999; `down`, `up` lại. Ca thứ hai: tin `RENT` 499 999 (xóa mềm) → migration lỗi, dữ liệu và bảng `migrations` không đổi | `pnpm test:infra` | Log "Migration … failed" khi chạy test là ca lỗi cố ý |
| T1.7 ở test đã có | `listing-crud.infra-spec.ts`: body không còn cọc; test 27–30 sửa theo v2.2; khối mới test 41–44, 47 (cọc tự tính, gửi cọc → `400`, giá tối thiểu, sửa giá, thứ tự `404 → 403 → 2b → 2a`, số truy vấn). `listing-internal.infra-spec.ts` test 45. `helpers/listing-fixtures.ts`: tin `RENT` không ghi cọc → `depositOf(priceVnd)`. `seed-listings.infra-spec.ts`: cọc seed = `depositOf` | `pnpm test:infra` | Fixture tìm kiếm 5.000 tin giữ cọc cố định: DB không ép cọc = 10% (`RE.LISTING §7` mục 27) |
| `src/listing/jobs/interval-job.ts` (+ spec) | T2.9: khung chạy định kỳ chép nguyên từ `services/rental/src/rental/jobs/interval-job.ts` — đăng ký `setInterval` vào `SchedulerRegistry` lúc khởi động, `0` = tắt, lượt trước chưa xong thì bỏ lượt mới, lỗi chỉ log `warn`, dọn khi tắt. Spec 5 ca (test 49) | `HoldReleaseJob` kế thừa | Trùng với rental: tech-debt #29 (đưa vào `_template-nest`) |
| `src/listing/jobs/hold-release.job.ts` (+ spec) | T2.9 (`RE.LISTING §2.3`): `runOnce()` một câu `WITH o AS (SELECT ...) UPDATE listings ... RETURNING` đưa tin `HELD` quá `held_until` + `graceSeconds` về `AVAILABLE`, xóa `held_*`, `version + 1`; trả `{ released, ids }`; ≥ 1 tin → log `warn` kèm id và `oldDepositId`. Spec 5 ca (test 48) | `ListingModule` (provider + `HOLD_RELEASE_CONFIG`), lịch `LISTING_HOLD_RELEASE_INTERVAL_MS` | 1 truy vấn mỗi lượt, dùng `ix_listings_held_until` |
| `src/database/migrations/1733700000000-listings-held-until-index.ts` | T2.9: partial index `ix_listings_held_until (held_until) WHERE status = 'HELD' AND deleted_at IS NULL`; `down` bỏ index | `pnpm migration:run` | Không đổi dữ liệu |
| T2.9 ở các file đã có | `package.json` thêm `@nestjs/schedule` 6.1.3; `config/env.validation.ts` hai biến (chu kỳ `0..3600000`, mặc định 60000; đệm `60..86400`, mặc định 300) + 8 ca test (test 50); `listing.module.ts` `ScheduleModule.forRoot()`, `HoldReleaseJob`; `test/setup-env.ts`, `setup-infra-env.ts` đặt chu kỳ `0`; `.env.example` gốc và listing, compose khối `listing` | | Lịch tắt trong test để fixture `HELD` quá hạn không bị nhả giữa chừng |
| `test/listing-hold-release.infra-spec.ts` | T2.9 test 51–54 với Postgres thật: tin mồ côi quá đệm → `AVAILABLE`; quá hạn dưới đệm, còn hạn, `DEPOSITED`, `HIDDEN`, đã xóa mềm → không đổi; sau khi nhả đẩy `AVAILABLE` đơn cũ `200`, `DEPOSITED` `409`, giữ chỗ đơn mới `200`; 1 truy vấn; index và `down` | `pnpm test:infra` | |
| `.env.example`, `Dockerfile` | Cấu hình dev, ảnh Docker | | |
| `infra/compose/docker-compose.yml` (khối `listing`) | Service `re-listing`, không publish cổng; `S3_*` lấy từ `.env` (R2, T1.4) | gateway gọi `http://listing:3002` | Chạy kèm `--profile dev` (cần `postgres`; không còn container `s3`) |

## 4. Quyết định không hiển nhiên

| Quyết định | Lý do | Phương án đã loại | Căn cứ |
|---|---|---|---|
| Ghi trạng thái bằng một câu `UPDATE ... WHERE` | Hai request đồng thời: một bên thắng, không có cửa sổ kiểm tra-rồi-ghi. `hide` dùng cùng điều kiện `status = 'AVAILABLE'` với giữ chỗ nên không đè lên đơn | Đọc rồi ghi, khóa ứng dụng | ADR-0010, BR-06, `Processing_Flow §3–4` |
| Khóa dòng tin (`FOR UPDATE`) rồi **đếm ảnh bằng câu riêng** | Ở READ COMMITTED, subquery đếm trong cùng câu `FOR UPDATE` dùng snapshot cũ: hai request cùng thấy 9 ảnh và cùng thêm. Test 16 bắt được lỗi này | Đếm bằng subquery cùng câu; `UNIQUE` trên `(listing_id, sort_order)` | `RE.LISTING §1.2` mục 8 |
| `PATCH` đọc dòng bằng `FOR UPDATE` trong transaction ngắn | Quyết định "về `PENDING_REVIEW`" dựa trên trạng thái duyệt hiện tại; quản trị viên không chen vào giữa | CASE trong SQL lặp điều kiện nhiều lần | `API_Spec §1.1` |
| `HeadObject` gọi ngoài transaction | Không giữ transaction khi gọi mạng | Gọi trong transaction | `coding-convention §4` |
| Ảnh không hợp lệ thì `deleteObject`, lỗi xóa chỉ log | Không để rác trên S3; kết quả `400` không phụ thuộc việc dọn | Bỏ qua | A chốt 2026-11-19 |
| Ảnh lấy URL mà không xác nhận không được dọn | Ghi nợ, phạm vi đồ án | Job quét S3 | `tech-debt.md` #14 |
| Xác nhận lại cùng key → `200` kèm ảnh đã có | Idempotent, kể cả đua hai lời gọi (bắt `23505`) | `409` | A chốt 2026-11-19 |
| Key ảnh do service sinh, route 8 kiểm dạng `listings/{id}/{uuid}.{ext}` | Client không đặt key, không dùng key của tin khác hay `..` | Tin client | `security-policy §5` |
| Dùng SQL thuần, entity chỉ khai báo cột | PostGIS (`ST_Y`, `ST_SetSRID`), `RETURNING`, `FOR UPDATE OF` | QueryBuilder, repository | T2.3 dùng tiếp cho `ST_DWithin`, `ST_Distance` |
| Bộ dựng SQL tìm kiếm là hàm thuần, count và data chung một `WHERE` | `total` luôn khớp tập trả về; test không cần DB cho phần dựng câu; giá trị chỉ ở tham số (chống injection), chỉ cột và hướng sắp xếp lấy từ bảng cố định | Nối chuỗi ở service; QueryBuilder | `RE.LISTING §1.3`, `non-functional-standards §1` |
| Ảnh bìa bằng `LEFT JOIN LATERAL ... LIMIT 1` trong câu data | Số truy vấn cố định (2), không truy vấn ảnh theo từng tin hay thêm truy vấn ảnh cho trang | Dùng `presenter.present` (thêm 1 truy vấn, trả `images[]` không cần ở trang kết quả) | `Processing_Flow §5` |
| `lat`/`lng` không `radiusKm`: không lọc bán kính, vẫn có `distanceM` | Cho `sort=distance` mà không giới hạn vùng (A chốt 2026-11-20) | Bắt buộc `radiusKm` | `API_Spec §1.3` |
| ~~`district` so khớp đúng chuỗi~~ → T2.6: lọc `districtId`, `cityId` | Chọn từ danh mục nên không còn lệch chữ; `ix_listings_search` chuyển sang `district_id`, thêm `ix_listings_city` | Giữ chuỗi + `unaccent` | `RE.LISTING` v1.5 §1.3 |
| T2.6: `listings` chỉ lưu `city_id`, `district_id`, tên lấy từ danh mục | Một nguồn tên; FK chặn id rác | Lưu cả id và tên; chỉ thêm API danh sách cho dropdown | Người dùng chọn 2026-11-26, ADR-0015 |
| T2.6: tên tỉnh, quận bằng truy vấn con theo PK trong `locationColumns` | Dùng được trong `INSERT/UPDATE ... RETURNING` nên không phải viết lại mọi câu ghi, không thêm lượt truy vấn | CTE `WITH w AS (… RETURNING) SELECT … JOIN` | `decisions-log.md` (local-dev) 2026-11-26 |
| T2.6: quận không thuộc tỉnh → `400 VALIDATION_FAILED` (`details` ở `districtId`), không thêm mã lỗi | Đây là lỗi đầu vào; tránh thêm mã cần nhóm chốt | `LISTING_LOCATION_INVALID` mới | `RE.LOCATION §4` |
| T2.6: sửa tin kiểm cặp SAU `lockOwned` | Giữ thứ tự 404 → 403 → 2a (người lạ không dò được id danh mục qua lỗi 400) | Kiểm trước khi đọc tin | `RE.LISTING §1.2` |
| T2.6: `GET /districts` với `cityId` không có → `200` rỗng | Không cần mã lỗi mới, một truy vấn | `404 LISTING_CITY_NOT_FOUND` với đường dẫn lồng | Người dùng chọn 2026-11-26 |
| T2.6: id danh mục sinh `gen_random_uuid()` lúc migration | Theo `api-convention §8`; client, seed, test tra id qua API hoặc theo tên | Mã ĐVHC làm khóa chính | `RE.LOCATION §1.1` |
| T2.6: migration xóa cứng tin không ánh xạ được, rồi `NOT NULL` | Không còn tin "không có quận"; mọi response luôn có tên | Để `NULL`, báo số dòng | Người dùng chốt 2026-11-26 |
| Giữ chỗ là một `UPDATE ... WHERE status = 'AVAILABLE' OR (HELD AND held_until < now())` | Postgres khóa dòng: lệnh thứ hai chờ rồi đánh giá lại `WHERE`. Chỗ giữ của đơn không tạo được tự hết hạn (A9). Đơn bị gọi lại cùng `depositId` thì 0 dòng, đọc lại thấy cùng đơn → `200` | `SELECT FOR UPDATE` rồi ghi; khóa Redis ở listing | BR-05, BR-06, `Processing_Flow §3` |
| Đổi trạng thái: một `UPDATE ... status = ANY(nguồn hợp lệ)` cho mỗi đích | Tập nguồn của đích lấy từ bảng `STATUS_TRANSITIONS`, một truy vấn thay vì thử từng cặp | Mỗi cặp một `UPDATE` | `API_Spec §2.2` |
| Đích `AVAILABLE` mà tin đã `AVAILABLE` → `200` với mọi `depositId` | Về `AVAILABLE` xóa `held_by_deposit_id` nên không còn kiểm "cùng đơn"; rental retry bù trừ vẫn phải nhận `200`. Tin của đơn khác → `409 LISTING_INVALID_STATUS` kèm `details`. Hệ quả cho rental ghi ở `van-de-can-quyet-dinh.md` C20 | Bắt buộc cùng `depositId` (rental retry sẽ `409`) | A chốt 2026-11-20 |
| `/internal/*` dùng `@InternalApi('rental')` (T1.6) | Không tin mạng: thiếu/sai `X-Internal-Token` `401`, service khác `403`; gateway vẫn chặn từ ngoài (smoke: `404`) | Tin mạng Docker (`@Public()`, trước T1.6); JWT service; mTLS | ADR-0017 |
| `rowsOf` bọc mọi `UPDATE ... RETURNING` | TypeORM + Postgres trả `[dòng, số]` cho UPDATE/DELETE, mảng dòng cho SELECT/INSERT | Đoán kiểu ở từng chỗ | Lỗi 500 phát hiện ở infra test |
| Seed không ghi đè tin đã có (`ON CONFLICT (id) DO NOTHING`) | Đang demo, chạy thử saga hay sửa tin xong chạy lại seed không được mất dữ liệu. Muốn về gốc thì reset DB | `ON CONFLICT DO UPDATE` | A duyệt 2026-11-20 |
| Seed tin không đọc `identity_db`, id chủ trọ viết cứng ở hai nơi | listing không import code hay DB của identity (ADR-0005); bảng id ở `RE_Docker_Local_Guide.md §5` là nguồn đối chiếu | Dùng file chung giữa hai service | `architecture.md §6` |
| Không seed `HELD`, `DEPOSITED`, ảnh | Hai trạng thái cần `held_by_deposit_id` của đơn có thật; ảnh cần đối tượng trên S3 | Tạo đơn giả, upload ảnh trong seed | A duyệt 2026-11-20 |
| Bản chép template còn `src/messaging`, migration messaging | ADR-0014: không sửa riêng bản chép | Xóa phần thừa | `tech-debt.md` #15 |
| Không tạo bucket lúc khởi động (T1.4) | Token R2 *Object Read & Write* không có quyền `CreateBucket` (`AccessDenied`): giữ bước này thì mỗi lần khởi động có 10 dòng log giả; bucket tạo tay trên dashboard | Thêm biến tắt `S3_AUTO_CREATE_BUCKETS`; token Admin | ADR-0016, C26, `RE.SERVICE_TEMPLATE` v2.2 |
| T2.7: tin `SALE` lưu cọc `NULL` (CHECK theo loại), không dùng `0` | Không có giá trị giả lọt sang rental, payment; DB tự chặn `SALE` có cọc và `RENT` không cọc | Lưu `0`; vẫn bắt nhập cọc | Người dùng chốt 2026-11-29 (C31) |
| T2.7: `listingType` không sửa được | Tin `HELD`/`DEPOSITED` không thể đổi sang `SALE` giữa chừng; không phải xử lý cọc khi đổi loại | Cho đổi khi `AVAILABLE` | Người dùng chốt 2026-11-29 |
| T2.7: tin `SALE` giữ chỗ → `409 LISTING_NOT_AVAILABLE`, chặn ở cả listing (SQL) và rental (bản chụp) | Không thêm mã lỗi; listing là nơi quyết định cuối (một câu `UPDATE`), rental chặn sớm để khỏi gọi `hold` thừa và bảo đảm `amount_vnd` không `null` | Mã lỗi mới `LISTING_NOT_FOR_RENT` | `RE.LISTING §2.1`, `RE.DEPOSIT_SAGA` v1.5 |
| T2.7: cọc của tin `SALE` khi sửa chặn ở service, không ở DTO | DTO route 2 không biết loại tin đã lưu; service đã đọc dòng `FOR UPDATE` nên không thêm truy vấn, giữ thứ tự 404 → 403 → 400 | Đọc tin trong validator | `RE.LISTING §1.1` |
| T2.8: số phòng tùy chọn, `NULL` = chưa khai | Tin cũ không có số liệu; client cũ không hỏng; phân biệt "0 phòng ngủ" (studio) với "chưa khai" | Bắt buộc; mặc định `0` | Người dùng chốt 2026-11-29 (C32) |
| T2.8: sửa số phòng không duyệt lại | Cùng nhóm thông số với diện tích, giá | Xếp vào nội dung hiển thị | Người dùng duyệt kế hoạch 2026-11-29 |
| T2.8: `minBedrooms` loại tin chưa khai | `NULL >= n` không đúng trong SQL nên tự loại; người lọc cần chắc chắn đủ phòng | `COALESCE(bedrooms, 0)` | `RE.LISTING §1.3` |
| T1.7: cọc tính ở service, chủ trọ không nhập | BR-04 mới (C33): cọc thống nhất 10% giá thuê; một hàm `depositOf` cho tạo, sửa giá, seed nên không lệch | Cho nhập rồi kiểm "= 10%" (thừa trường); tính ở giao diện (client không tin được) | `RE.LISTING §1.1`, C33 |
| T1.7: gửi `depositAmountVnd` → `400` trường lạ, không có giai đoạn chuyển tiếp | Giống mọi trường lạ khác (`forbidNonWhitelisted`), không thêm luật riêng | Nhận rồi bỏ qua (phải thêm luật và nhớ gỡ) | A chốt 2026-11-30 |
| T1.7: giá tối thiểu khi sửa kiểm ở service (mục 2b), khi tạo kiểm ở DTO | DTO route 2 không biết loại tin đã lưu; service đã khóa dòng nên không thêm truy vấn; kiểm trước 2a để không tốn truy vấn danh mục | Kiểm ở DTO cho mọi tin (sai với tin `SALE`) | `RE.LISTING §1.2` |
| T1.7: chia `/ 10_000` rồi `Math.round`, không nhân `0,1` | Phần lẻ `.5` (dư 5 000) biểu diễn chính xác; khớp `ROUND(numeric)` của Postgres trong migration | `priceVnd * 0.1` (sai số số thực ở mốc `.5`) | test 40, 46 |
| T1.7: DB chỉ CHECK giá tối thiểu, không CHECK "cọc = 10%" | Luật tính ở một hàm; fixture test chèn SQL không bị ràng buộc | CHECK cứng (phải sửa fixture 5.000 tin) | A chốt sau review thiết kế (`RE.LISTING §7` mục 27) |
| T1.7: migration dừng khi gặp tin `RENT` < 500.000 đ, không tự sửa giá | Giá là dữ liệu của chủ trọ; tự nâng giá là đổi nội dung tin | Nâng lên 500.000; xóa tin | C33 |
| T2.9: tin `HELD` mồ côi do listing tự nhả bằng job (phương án (c) của C28) | Rental không biết tin mồ côi (không có đơn); saga chặn bản chụp `HELD` nên A9 không chạy; giao diện thấy `HELD` ẩn nút đặt cọc, nên phải sửa thật cột `status` | (a) bản chụp thêm `heldUntil` (đổi hợp đồng, tin vẫn hiện "đang giữ"); (b) bản chụp trả trạng thái hiệu lực (đổi nghĩa trường) | C28, `RE.LISTING §2.3` |
| T2.9: khoảng đệm 5 phút sau `held_until` | Tại `held_until` listing không phân biệt tin mồ côi với tin có đơn rental đang xử lý (hủy link, webhook `PAID` đang tới); `HoldExpiryJob` của rental chạy mỗi 5 giây nên trong đệm tin có đơn đã được nhả; link payOS hết hạn đúng `held_until` | Nhả ngay lúc hết hạn (giành chỗ của người vừa trả tiền) | A chốt 2026-11-30 |
| T2.9: điều kiện lặp ở CTE và ở dòng đích | Sau khi khóa dòng Postgres đánh giá lại điều kiện trên `l`; lời giữ chỗ của rental chen vào thì dòng bị loại | `SELECT ... FOR UPDATE` rồi `UPDATE` riêng (2 truy vấn) | `RE.LISTING §2.3` |
| T2.9: chép `IntervalJob` từ rental, không import | Mỗi service build, deploy riêng; không import chéo (CLAUDE.md §8); khung chưa có trong template | Đưa vào `_template-nest` ngay (rộng hơn C28) | Reuse Report T2.9, tech-debt #29 |
| T2.11: route riêng cho quản trị viên, không thêm lọc vào route 6 | Route 6 chỉ trả tin của `sub` (chủ trọ); quản trị viên cần mọi chủ trọ. Gộp vào một route sẽ phải rẽ nhánh theo vai trò trong cùng handler | Thêm `approvalStatus` vào `/listings/mine` (phương án (b)) | C48, `RE.LISTING §1.5` |
| T2.11: chờ duyệt sắp cũ nhất trước, còn lại mới nhất trước | Hàng chờ xử lý theo thứ tự đến; danh sách đã duyệt/từ chối xem cái mới trước như route 6 | Một thứ tự cho mọi bộ lọc; thêm tham số `sort` | `RE.LISTING §7` mục 36 |
| T2.11: `findForAdmin` riêng, không gộp với `findMine` | `findMine` thuộc route 6 đã merge; khác `WHERE` và hướng sắp xếp; gộp phải thêm tham số rẽ nhánh và sửa test cũ | Một hàm chung có `ownerId?` | Reuse Report T2.11 |
| T2.11: hướng sắp xếp lấy từ hằng `ASC`/`DESC` | `ORDER BY` không tham số hóa được; giá trị chọn theo enum đã kiểm ở DTO, không ghép chuỗi người dùng nên không SQL injection | Dựng câu bằng TypeORM QueryBuilder | `coding-convention.md`, `security-policy.md` |

## 5. Câu hỏi vấn đáp

| Câu hỏi | Trả lời ngắn | Xem thêm |
|---|---|---|
| Hai chủ trọ cùng sửa/xóa tin của nhau thì sao? | `403 LISTING_NOT_OWNER`, kiểm bằng `sub` của JWT, không tin `ownerId` trong body | `API_Spec §1.2`, test 1 (T04) |
| Vì sao không xóa được tin đang có đơn cọc? | `UPDATE ... WHERE status NOT IN ('HELD','DEPOSITED')`; 0 dòng thì `409 LISTING_HAS_ACTIVE_DEPOSIT` | `Processing_Flow §4`, test 2 (T18) |
| Ảnh quá 5 MB bị chặn ở đâu? | Presigned PUT không giới hạn kích thước, nên `HeadObject` sau khi tải; quá cỡ thì `400` và xóa object | `gotchas.md`, test 12 |
| Sửa gì thì tin phải duyệt lại? | Nội dung hiển thị hoặc thêm ảnh: `APPROVED → PENDING_REVIEW`; tin `REJECTED` sửa gì cũng nộp lại; giá, cọc, diện tích, tiện ích thì giữ `APPROVED` | `API_Spec §1.1`, `listing-edit.rules.spec.ts` |
| Hai quản trị viên duyệt cùng lúc? | Một người thắng bằng `WHERE approval_status = 'PENDING_REVIEW'`, người kia `409 LISTING_ALREADY_REVIEWED` | Test 3 |
| Tin `HIDDEN` có xem được không? | Chi tiết công khai vẫn trả; tìm kiếm loại tin ẩn | `API_Spec §1.4` |
| Hai người cùng đặt cọc một phòng thì sao? | Hai lời giữ chỗ chạy `UPDATE ... WHERE status = 'AVAILABLE'`; Postgres khóa dòng, bên chậm thấy `HELD` nên 0 dòng → `409 LISTING_NOT_AVAILABLE`. Test 7: 50 lời đồng thời trên Postgres thật, đúng một `200` | `Processing_Flow §3`, test 7 (T07) |
| Rental gọi giữ chỗ nhưng không nhận được trả lời thì chỗ bị kẹt? | Không: tin `HELD` quá `held_until` được coi là trống, đơn mới giữ được (test 9) | A9, `API_Spec §2.1` |
| Tìm trong bán kính 2 km hoạt động thế nào? | `ST_DWithin(location::geography, điểm, 2000)` trên `geography` (mét); dùng index GiST `ix_listings_location`. Plan thật: `Bitmap Index Scan on ix_listings_location` (≈5.000 dòng) | `API_Spec §1.3`, test 4 (T05) |
| Vì sao test dùng haversine mà không tin `ST_Distance`? | Đối chứng độc lập: không dùng PostGIS để tự kiểm PostGIS (sai số cầu so với spheroid < 0,5%, test cho ±1%) | `listing-search.infra-spec.ts` |
| Hỏi `radiusKm` mà không có tọa độ thì sao? | `400 VALIDATION_FAILED`: `lat` và `lng` phải đi cùng nhau và đi kèm `radiusKm` hoặc `sort=distance` | `API_Spec §1.3`, test 19 |
| Rental gọi lại bước nhả chỗ thì sao? | Idempotent: đã `AVAILABLE` → `200`. Tin đã giao cho đơn khác → `409`; rental coi là kết cục cuối (đề xuất, chờ C chốt ở T3.3) | `API_Spec §2.2`, C20 |
| Chạy seed hai lần có nhân đôi tin không? | Không: id cố định và `ON CONFLICT (id) DO NOTHING`; lần hai `created 0, existing 30`. Tin đã sửa tay giữ nguyên | `seed-listings.infra-spec.ts` |
| Vì sao seed tin chạy được khi chưa có chủ trọ? | `owner_id` không có khóa ngoại sang `identity_db`; seed người dùng ở identity (`seed:users`) để chủ trọ đăng nhập được | ADR-0005, `RE_Docker_Local_Guide.md §5` |
| Vì sao không tin nào nằm sát 2 km hay 3 km? | PostGIS tính trên spheroid, haversine trên mặt cầu: lệch dưới 0,5%; cách xa ranh ±50 m để tập kết quả không phụ thuộc cách tính | `seed-listings.spec.ts` |
| Vì sao listing không có `clients/` hay outbox? | Không gọi và không phát sự kiện; rental gọi listing, không ngược lại | `architecture.md §7`, ADR-0004 |
| Vì sao vẫn dùng quận/huyện khi cả nước đã bỏ cấp huyện từ 1/7/2025? | Khớp Báo cáo v2, FR03 "lọc theo quận" và thói quen tìm phòng; đổi sang phường/xã là đổi mô hình dữ liệu lớn. Đánh đổi ghi ở ADR-0015 | ADR-0015 |
| Chủ trọ gửi quận của Hồ Chí Minh nhưng tỉnh Hà Nội thì sao? | `400 VALIDATION_FAILED`, `details: [{ field: "districtId" }]`; `isDistrictInCity` là một câu `WHERE id AND city_id`; không ghi gì | `RE.LISTING §1.2` mục 2a, test 23 |
| Lấy tên tỉnh, quận có làm tăng số truy vấn không? | Không: truy vấn con theo PK nằm trong cùng câu SELECT/RETURNING. Đo: tạo 3, sửa tỉnh/quận 4, chi tiết 2, tìm kiếm 2 | `Processing_Flow §5`, test 26 |
| Danh mục đổi giữa các môi trường thì client làm sao? | Id sinh ngẫu nhiên lúc migration nên luôn lấy qua `GET /cities`, `GET /districts`; seed và test tra theo tên | `RE.LOCATION §1.1` |
| Tin cũ có tên tỉnh/quận lạ khi nâng cấp DB thì sao? | Migration v1.5 xóa cứng tin đó cùng ảnh và báo số lượng; `down` không khôi phục được | `RE.LISTING §6.1`, test 25 |
| Muốn thêm tỉnh mới? | Viết migration nạp dữ liệu mới, không sửa migration `1733200000000` | `RE.LOCATION §6` |
| Vì sao `GET /districts` chỉ 1 truy vấn trong khi thiết kế ghi 2? | `findAndCount` của TypeORM bỏ câu `count` khi trang đầu chưa đầy; trang sau vẫn 2 câu | `location.infra-spec.ts` test 9 |
| Ảnh lưu ở đâu, dev và production có khác không? | Cloudflare R2, bucket `listing-images` riêng tư; trình duyệt PUT/GET thẳng bằng presigned URL (CORS cho origin giao diện). Dev và production chung bucket tới go-live, lúc đó reset cùng database | ADR-0016 |
| Server có kết nối được R2 không, xem ở đâu? | `/health` → `checks.s3` (`HeadBucket listing-images`); sai khóa hoặc chưa có bucket thì `down` | `storage.service.ts`, `RE_Docker_Local_Guide.md` |
| Tin cần bán khác tin cho thuê ở đâu? | Cột `listing_type = 'SALE'`: không có cọc (`depositAmountVnd: null`), giữ chỗ trả `409`, rental từ chối đặt cọc. Còn lại giống hệt: duyệt, ảnh, tìm kiếm (`?listingType=SALE`) | `RE.LISTING §1.1`, test 27–33 |
| Giao diện biết ẩn nút đặt cọc bằng gì? | `listingType` có trong `ListingDto`, `ListingSummaryDto`; `SALE` thì không hiện nút | `RE.LISTING` CHANGELOG v2.0 |
| Lọc "ít nhất 2 phòng ngủ" có ra tin chưa khai số phòng không? | Không: `bedrooms >= 2` với `NULL` là không đúng nên tin bị loại; không lọc thì vẫn hiện (số phòng `null`) | `RE.LISTING §1.3`, test 38 |
| Tiền cọc tính thế nào, ai tính? | Listing tính khi tạo tin `RENT` và mỗi lần sửa giá: `round(giá / 10 000) × 1 000`, tức 10% làm tròn tới 1.000 đ; chủ trọ không nhập, gửi lên bị `400` | `listing-deposit.rules.ts`, `RE.LISTING §1.1`, BR-04 |
| Sửa giá khi đã có người đặt cọc thì đơn đó có đổi tiền cọc không? | Không: rental giữ bản chụp lúc tạo đơn (ADR-0005); chỉ đơn mới nhận cọc theo giá mới | `RE.LISTING §6.4`, test 45 |
| Vì sao giá thuê tối thiểu 500.000 đ? | Để cọc ≥ 50.000 đ (C33); tin cần bán không áp | BR-04, test 43 |
| Nâng cấp DB đang có tin giá thấp thì sao? | Migration báo lỗi kèm số tin và id, hoàn tác toàn bộ; sửa giá rồi chạy lại | `1733600000000`, test 46 |
| Làm tròn ở code và ở SQL có lệch nhau không? | Không: cùng làm tròn `.5` lên với số dương (`Math.round`, `ROUND(numeric)`); test 40 và 46 cùng mốc 2 345 000 → 235 000 | `listing-deposit.rules.ts`, migration |
| Tin đang "giữ chỗ" mà người thuê bỏ đi thì sao? | Có đơn: `HoldExpiryJob` của rental hủy link, đơn `EXPIRED`, tin về `AVAILABLE` vài giây sau hạn. Không có đơn (mồ côi): `HoldReleaseJob` của listing nhả sau hạn + 5 phút | `RE.LISTING §2.3`, `Processing_Flow §7` |
| Khi nào có tin `HELD` mồ côi? | Listing đã giữ chỗ nhưng rental không có đơn: rental timeout ở lời giữ chỗ, ghi đơn lỗi rồi nhả chỗ cũng lỗi, hoặc rental tắt giữa hai bước | C28 |
| Vì sao không nhả ngay lúc hết hạn? | Người thuê có thể vừa trả tiền trước hạn mà webhook chưa tới; rental cần thời gian xử lý đơn có thật. Đệm 5 phút tách rõ: trong đệm là việc của rental, sau đệm là tin rental không quản | `RE.LISTING §2.3` |
| Job chạy cùng lúc với lời giữ chỗ thì sao? | Một câu `UPDATE` có điều kiện; Postgres khóa dòng, câu sau đánh giá lại điều kiện nên không ghi chồng | test 53 |
| Chạy nhiều bản sao listing thì job có chạy trùng không? | Có thể chạy cùng lúc nhưng vẫn đúng: lần thứ hai không khớp dòng nào vì tin đã `AVAILABLE` | `RE.LISTING §2.3` |
| Quản trị viên tìm tin chờ duyệt ở đâu? | `GET /api/v1/admin/listings?approvalStatus=PENDING_REVIEW` (T2.11), tin cũ nhất trước; rồi duyệt/từ chối bằng route 9, 10 | `RE.LISTING §1.5` |
| Chủ trọ gọi route 13 được không? | Không: `@Roles('ADMIN')` ở service trả `403 FORBIDDEN_ROLE`, gateway cũng chặn `/api/v1/admin/*` (hai lớp) | test 58 |
| Danh sách có trả tin đã xóa, tin đang ẩn không? | Không trả tin đã xóa mềm; có trả tin `HIDDEN`, `HELD`, mọi loại tin, để quản trị viên thấy đủ | test 56 |
| Route 13 tốn mấy truy vấn, có tăng theo số tin? | 3 cố định (đếm, dữ liệu, ảnh của cả trang trong một câu), 1 khi rỗng; `pageSize` tối đa 50 | `Processing_Flow.md §5`, test 58 |
| Lọc theo trạng thái duyệt có index không? | Có: `ix_listings_search` bắt đầu bằng `approval_status`; sắp xếp dùng `ix_listings_created` (quét ngược cho `ASC`); không cần index mới | `RE.LISTING §1.5` |
| Vì sao test 58 bỏ câu quét `outbox_events` khi đếm? | `OutboxRelay` chạy nền trên cùng `DataSource`, câu quét rơi vào lúc đếm làm thừa 1 (tech-debt #26); bỏ riêng câu đó để đếm đúng 3 của route | tech-debt #26 |

## 6. Hạn chế đã biết

| Hạn chế | Ảnh hưởng | Hướng xử lý |
|---|---|---|
| Ảnh lấy upload-url nhưng không xác nhận nằm lại trên S3 | Tốn dung lượng | Job dọn hoặc lifecycle rule (`tech-debt.md` #14) |
| `listing_db` có bảng `outbox_events`, `processed_events` không dùng | Không ảnh hưởng | `tech-debt.md` #15 |
| `/internal/*` xác thực bằng token tĩnh (T1.6); `heldUntil` không giới hạn | Lộ `INTERNAL_TOKEN_RENTAL` là giữ chỗ được tới năm bất kỳ | Xoay tay token (ADR-0017); giới hạn `heldUntil` ngoài phạm vi T1.6 |
| `EXPLAIN` chỉ chứng minh GiST ổn định trên dữ liệu đủ lớn (~5.000 dòng) | Seed ~30 dòng: planner có thể đổi plan khi thống kê khác. Trên seed thật (2026-11-20, sau `ANALYZE`): `Bitmap Heap Scan` ← `Bitmap Index Scan on ix_listings_location`, 15 dòng, 6,5 ms | Test 4 (T2.3) là bằng chứng chính |
| Tìm kiếm phân trang bằng `OFFSET` | Trang rất sâu chậm dần (chặn `pageSize ≤ 50`, dữ liệu đồ án nhỏ) | Phân trang theo con trỏ nếu cần |
| Danh mục theo địa giới trước 1/7/2025, chỉ 5 tỉnh | Không đúng pháp lý hiện hành; tin ngoài 5 tỉnh không đăng được | Thêm tỉnh bằng migration; địa giới mới cần ADR thay ADR-0015 |
| Kiểm cặp tỉnh/quận khi sửa chạy trên kết nối khác transaction đang khóa tin | Không sai vì danh mục không đổi lúc chạy và FK vẫn chặn | Giữ nguyên |
| Migration v1.5 xóa tin không khớp: object ảnh trên S3 nằm lại, đơn rental trỏ tin đó nhận 404 | Chỉ dữ liệu dev | Cùng tech-debt #14 |
| Đổi hợp đồng công khai (`city`/`district` → id) | Giao diện cũ gửi chuỗi nhận `400` | Repo `real-estate` sửa form và bộ lọc cùng đợt |
| Tìm kiếm không cache | Mỗi lần gọi chạm DB | Không cần ở phạm vi đồ án |
| Hai infra-spec mới lặp phần dựng app, schema, đếm truy vấn của `listing-crud.infra-spec.ts` | Khó bảo trì | Gom vào `test/helpers/` (cùng loại tech-debt #13) |
| `address` bắt buộc và `description` ≤ 5000 chỉ kiểm ở API (A chốt 2026-11-20, `RE.LISTING` v1.3); từ T2.6 `city_id`, `district_id` đã `NOT NULL` | DDL vẫn cho `address` `NULL`; dữ liệu chèn thẳng vào DB có thể thiếu | Thêm `NOT NULL` bằng migration nếu cần (đổi bảng, MAJOR) |
| Ảnh quá giới hạn 10 khi xác nhận, ảnh hợp lệ nằm lại trên S3 | Như trên | Cùng tech-debt #14 |
| Dev và production dùng chung bucket R2 tới go-live (T1.4) | Ảnh thử lẫn ảnh thật nếu chưa reset | Reset cùng lúc DB và bucket trước go-live; sau go-live tách bucket dev (ADR-0016) |
| Test ảnh và đo số truy vấn cần internet và khóa R2 | Máy không có khóa thì hai khối đó bị bỏ qua | Điền `.env` gốc (`S3_*`, `S3_TEST_BUCKET`) |
| Tin `SALE` chưa có trạng thái "đã bán" | Chủ tin phải ẩn hoặc xóa khi đã bán | `RE.LISTING §8` mục 4 `[cần xác nhận]` |
| ~~`PATCH` gửi `depositAmountVnd: null` cho tin `RENT` qua được DTO, DB chặn → `500`~~ | Hết từ T1.7: `depositAmountVnd` không còn là trường của DTO, gửi (kể cả `null`) → `400` trường lạ | — |
| 30 tin seed chưa có số phòng (`NULL`) | Demo không thấy số phòng, lọc `minBedrooms` ra rỗng trên dữ liệu seed | A chốt 2026-11-30 (C32): giữ `NULL` |
| Kiểm chứng payOS thật tốn tối thiểu 50.000 đ mỗi lần (T1.7; trước 2.000 đ) | Phải ứng tiền; tiền vào tài khoản payOS của nhóm | Demo, thí nghiệm dùng webhook giả (`RE.LISTING §7` mục 28) |
| DB không ép cọc = 10% giá (T1.7) | Dữ liệu chèn thẳng SQL có thể lệch luật | Mọi đường ghi của ứng dụng đi qua `depositOf`; migration v2.2 tính lại dữ liệu cũ |
| Migration v2.2 `down` không khôi phục tiền cọc cũ | Chỉ dữ liệu dev | Giữ nguyên |
| Giao diện cũ còn gửi `depositAmountVnd` nhận `400` | Tạo/sửa tin lỗi cho tới khi repo `real-estate` bỏ ô tiền cọc | Sửa giao diện cùng đợt (`RE.LISTING` CHANGELOG v2.2) |
| T2.9: webhook `PAID` tới trễ hơn khoảng đệm sau `held_until` (tiền vào trước hạn) | Tin có thể đã bị job nhả và người khác giữ; rental đẩy `DEPOSITED` nhận `409` (C20) | Hiếm; xử lý tay bằng hoàn tiền (`RE.LISTING §2.3`) |
| T2.9: khung `IntervalJob` có hai bản (rental, listing) | Sửa một bản phải nhớ sửa bản kia | Đưa vào `_template-nest` (tech-debt #29) |
| T2.9: tin mồ côi vẫn hiện "đang giữ" tới khi job nhả (tối đa đệm + một chu kỳ, ~6 phút) | Người dùng chờ vài phút | Chấp nhận (ca hiếm) |
| T2.11: route 13 phân trang bằng `OFFSET` | Hàng chờ rất dài thì trang sâu chậm dần | Đủ cho phạm vi đồ án; con trỏ theo `(created_at, id)` nếu cần |
| T2.11: route 13 chưa lọc theo chủ trọ, loại tin, từ khóa | Quản trị viên lọc thêm phải lướt danh sách | Thêm tham số khi giao diện cần (sửa thiết kế trước) |
