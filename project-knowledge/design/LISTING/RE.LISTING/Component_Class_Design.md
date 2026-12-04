# RE.LISTING — Thiết kế thành phần

| | |
|---|---|
| **Service** | `services/listing/src/listing/` |
| **Quy ước** | `standards/coding-convention.md`, `standards/non-functional-standards.md` |
| **Chủ sở hữu / Cập nhật / Phiên bản** | hoang.lv — 2026-12-04 — v2.5 (v1.5: C25; v2.0 `listingType`: C31, v2.1 `bedrooms`/`bathrooms`: C32 — A chốt 2026-11-30; v2.2 tiền cọc tự tính: C33; v2.3 job nhả giữ chỗ mồ côi: C28; v2.4 danh sách tin cho quản trị viên: C48; v2.5 trả phòng `RENTED → AVAILABLE`: B 2026-12-04 — `implementation/van-de-can-quyet-dinh.md`) |

## 1. Cấu trúc

```text
src/listing/
├─ listing.module.ts
├─ controllers/
│  ├─ listings.controller.ts           # route 1–8, 11–12
│  ├─ listings.admin.controller.ts     # route 9–10, 13 (v2.4)
│  └─ listings.internal.controller.ts  # a, b, c (@Public, @ApiExcludeController)
├─ services/
│  ├─ listing-command.service.ts       # tạo, sửa, ẩn, xóa mềm; kiểm chủ sở hữu
│  ├─ listing-query.service.ts         # tìm kiếm PostGIS, chi tiết, của tôi (T2.2: findPublic, findMine; T2.3: search, snapshot)
│  ├─ listing-search.sql.ts            # hàm thuần: query route 11 → { countSql, dataSql, params } (T2.3)
│  ├─ listing-edit.rules.ts            # hàm thuần: sửa trường nào, ở trạng thái duyệt nào thì về PENDING_REVIEW (§1.1 API_Spec)
│  ├─ listing-review.service.ts        # duyệt, từ chối
│  ├─ listing-image.service.ts         # presign, HeadObject, lưu key
│  ├─ listing-hold.rules.ts            # hằng STATUS_TRANSITIONS (bảng §2.2 API_Spec) + hàm thuần chọn chuyển (T2.3)
│  └─ listing-hold.service.ts          # hold, changeStatus: UPDATE có điều kiện, 0 dòng thì đọc lại (T2.3)
├─ dto/ (search-listings.query, listing-summary.dto, hold, change-status, bản chụp nội bộ) entities/ (listing, listing-image) errors/listing.errors.ts
└─ seed/                               # 30 tin có tọa độ thật (Hà Nội), 3 chủ trọ (theo kế hoạch E3-7)
```

v1.5 (`cityId`, `districtId`; danh mục ở `RE.LOCATION/Component_Class_Design.md §1`):

| File | Sửa |
|---|---|
| `dto/create-listing.dto.ts`, `update-listing.dto.ts` | Bỏ `city`, `district`; thêm `cityId`, `districtId` (`@IsUUID`); route 2 hai trường đi cùng nhau như `lat`/`lng` |
| `dto/listing.dto.ts`, `listing-summary.dto.ts`, `services/listing.presenter.ts` | Thêm `cityId`, `districtId`; `city`, `district` lấy từ cột JOIN |
| `dto/search-listings.query.ts`, `services/listing-search.sql.ts` | `district` → `districtId`, thêm `cityId`; `JOIN cities, districts` lấy tên |
| `services/listing.sql.ts` | `listingColumns` thêm `city_id`, `district_id` và tên bằng truy vấn con theo PK (`(SELECT name FROM cities WHERE id = l.city_id) AS city`), dùng được cả trong `SELECT` lẫn `INSERT/UPDATE ... RETURNING`, không thêm lượt truy vấn |
| `services/listing-command.service.ts` | Gọi `LocationQueryService.isDistrictInCity` trước khi ghi (route 1; route 2 khi có hai trường) |
| `services/listing-edit.rules.ts` | Trường duyệt lại: `cityId`, `districtId` thay `city`, `district` |
| `entities/listing.entity.ts` | Bỏ `city`, `district`; thêm `cityId`, `districtId` |
| `seed/seed-listings.ts` | Ghi `city_id`, `district_id` bằng truy vấn con theo tên |
| `database/migrations/1733300000000-listings-location-ids.ts` | Mới (`API_Spec.md §6.1`) |
| `test/helpers/listing-fixtures.ts` và test infra đang dùng `city`, `district` | Dùng id tra từ danh mục |

v2.0 (`listingType` `RENT`/`SALE`, C31):

| File | Sửa |
|---|---|
| `entities/listing.enums.ts` | Thêm `LISTING_TYPES = ['RENT','SALE']`, `ListingType` |
| `entities/listing.entity.ts` | Thêm `listingType`; `depositAmountVnd: number \| null` |
| `database/migrations/1733400000000-listings-listing-type.ts` | Mới (`API_Spec.md §6.2`) |
| `dto/create-listing.dto.ts` | `listingType` tùy chọn (mặc định `RENT`); `depositAmountVnd` chỉ kiểm khi `RENT`; ràng buộc `SALE` không có `depositAmountVnd` |
| `dto/update-listing.dto.ts` | `PartialType(OmitType(CreateListingDto, ['listingType']))`: gửi `listingType` → `400` (trường lạ) |
| `dto/listing.dto.ts`, `listing-summary.dto.ts`, `internal-listing.dto.ts` | Thêm `listingType`; `depositAmountVnd` nullable |
| `dto/search-listings.query.ts`, `services/listing-search.sql.ts` | Bộ lọc `listingType`; cột `listing_type` trong `SUMMARY_COLUMNS` |
| `services/listing.sql.ts` | `listingColumns`, `ListingRow` thêm `listingType` |
| `services/listing-command.service.ts` | `INSERT` ghi `listing_type`, `deposit_amount_vnd` `NULL` khi `SALE`; `update` từ chối `depositAmountVnd` trên tin `SALE` (`400 VALIDATION_FAILED`, dòng đã đọc sẵn, không thêm truy vấn) |
| `services/listing-hold.service.ts` | `hold`: thêm `AND listing_type = 'RENT'` |
| `services/listing-query.service.ts` | Bản chụp trả `listingType` |
| `services/listing-edit.rules.ts` | `EditableFields.depositAmountVnd: number \| null` |
| `seed/seed-listings.data.ts` | Không đổi (30 tin `RENT` theo mặc định cột) |

v2.1 (`bedrooms`, `bathrooms`, C32):

| File | Sửa |
|---|---|
| `database/migrations/1733500000000-listings-rooms.ts` | Mới (`API_Spec.md §6.3`) |
| `entities/listing.enums.ts` | Hằng `MAX_ROOMS = 50` (một nguồn cho DTO và CHECK) |
| `entities/listing.entity.ts` | `bedrooms`, `bathrooms`: `number \| null` (`smallint`) |
| `dto/create-listing.dto.ts` (và `update-listing.dto.ts` qua `PartialType`) | `@IsOptional @IsInt @Min(0) @Max(MAX_ROOMS)` cho hai trường |
| `dto/listing.dto.ts`, `listing-summary.dto.ts` | Thêm hai trường nullable |
| `dto/search-listings.query.ts`, `services/listing-search.sql.ts` | `minBedrooms`, `minBathrooms`; cột trong `SUMMARY_COLUMNS` |
| `services/listing.sql.ts` | `ListingRow`, `listingColumns` thêm hai cột |
| `services/listing-command.service.ts` | `INSERT` ghi hai cột (`null` khi không gửi); `COLUMN_OF` thêm hai trường |
| `services/listing-edit.rules.ts` | `EditableFields` thêm hai trường; không thuộc `DISPLAY_FIELDS` (không duyệt lại) |

v2.2 (tiền cọc tự tính 10% giá thuê, C33):

| File | Sửa |
|---|---|
| `services/listing-deposit.rules.ts` (+ `.spec.ts`) | Mới, hàm thuần: `depositOf(priceVnd)` = `Math.round(priceVnd / 10_000) * 1_000`; hằng `MIN_RENT_PRICE_VND = 500_000` (một nguồn cho DTO, service, seed; CHECK ở migration ghi số cùng giá trị). Tên và chỗ đặt xác nhận bằng `reuse-scan` (developer Bước 2a) |
| `dto/create-listing.dto.ts` | Bỏ `depositAmountVnd`, `NoDepositForSale`, `checksDeposit`; `priceVnd` thêm ràng buộc: `listingType = RENT` thì `≥ MIN_RENT_PRICE_VND` (lỗi ở trường `priceVnd`, thông báo "Giá thuê tối thiểu 500.000 đ", cùng chuỗi với service khi sửa — một hằng dùng chung) |
| `dto/update-listing.dto.ts` | Không sửa code: `PartialType` thừa hưởng việc bỏ `depositAmountVnd` (gửi → `400` trường lạ). Giá tối thiểu kiểm ở service vì cần loại tin đã lưu |
| `services/listing-command.service.ts` | `create`: cọc = `RENT` ? `depositOf(priceVnd)` : `null`. `update`: bỏ `saleDepositRejected`; tin `RENT` có `priceVnd` → kiểm `≥ MIN_RENT_PRICE_VND` trên dòng đã đọc (`API_Spec.md §1.2` mục 2b), thêm `deposit_amount_vnd = depositOf(priceVnd)` vào cùng câu `UPDATE`; `COLUMN_OF` bỏ `depositAmountVnd` |
| `services/listing-edit.rules.ts` | `EditableFields` bỏ `depositAmountVnd` (không còn là trường người dùng sửa); bảng chú thích: `priceVnd` (cọc tính lại) giữ `APPROVED` |
| `seed/seed-listings.data.ts`, `seed/seed-listings.ts` | Bỏ `depositAmountVnd` của 30 tin; seed ghi `depositOf(priceVnd)` |
| `database/migrations/1733600000000-listings-deposit-ten-percent.ts` | Mới (`API_Spec.md §6.4`) |
| Test đang gửi `depositAmountVnd` trong body (`dto/create-listing.dto.spec.ts`, `test/*.e2e-spec.ts`, `test/*.infra-spec.ts`) | Bỏ trường khỏi body; kiểm số tự tính. Test 27–30, 34 sửa theo v2.2 |
| `test/helpers/listing-fixtures.ts` (chèn thẳng SQL, có cột `deposit_amount_vnd`) | Tin `RENT` ghi `depositOf(priceVnd)` để dữ liệu test khớp luật; tin `SALE` `NULL`. Fixture 5.000 tin của `listing-search.infra-spec.ts` (giá 2–10 triệu, cọc cố định) giữ nguyên: qua CHECK, DB không ép cọc = 10% (`API_Spec.md §7` mục 27) |
| `entities/listing.entity.ts`, `dto/listing.dto.ts`, `listing-summary.dto.ts`, `internal-listing.dto.ts`, `services/listing-query.service.ts`, `listing-hold.service.ts` | Không đổi (vẫn đọc, trả `depositAmountVnd`) |

v2.3 (`HoldReleaseJob`, C28):

| File | Sửa |
|---|---|
| `package.json` | Thêm `@nestjs/schedule` 6.1.3 (cùng bản rental; `architecture.md §5`) |
| `src/listing/jobs/interval-job.ts` (+ spec) | Khung chạy định kỳ như `services/rental/src/rental/jobs/interval-job.ts` (không chạy chồng, `0` tắt, lỗi chỉ log). Chép hay đưa vào template chốt ở `reuse-scan` (developer Bước 2a) |
| `src/listing/jobs/hold-release.job.ts` (+ spec) | Mới: `HoldReleaseJob extends IntervalJob`; `runOnce()` một câu `API_Spec.md §2.3`, trả `{ released, ids }`; log `warn` khi ≥ 1 tin |
| `src/config/env.validation.ts` (+ spec) | `LISTING_HOLD_RELEASE_INTERVAL_MS` (`0..3600000`, mặc định 60000), `LISTING_HOLD_RELEASE_GRACE_SECONDS` (`60..86400`, mặc định 300) |
| `src/listing/listing.module.ts` | `ScheduleModule.forRoot()`, provider `HoldReleaseJob` + `HOLD_RELEASE_CONFIG` lấy từ `ConfigService` |
| `src/database/migrations/1733700000000-listings-held-until-index.ts` | Mới (`API_Spec.md §6.5`) |
| `test/setup-infra-env.ts`, `test/setup-env.ts` | `LISTING_HOLD_RELEASE_INTERVAL_MS=0`: job không tự chạy trong test (fixture `HELD` quá hạn của `listing-internal` không bị nhả giữa chừng, không làm lệch đếm truy vấn — tech-debt #26) |
| `test/listing-hold-release.infra-spec.ts` | Mới: test 51–54 |
| `.env.example` (gốc, listing), `infra/compose/docker-compose.yml` (khối `listing`) | Hai biến |

v2.4 (danh sách tin cho quản trị viên, C48):

| File | Sửa |
|---|---|
| `dto/list-admin-listings.query.ts` | Mới: `ListAdminListingsQuery extends PageQueryDto`, `approvalStatus?` (`@IsOptional @IsIn(APPROVAL_STATUSES)`, dùng lại hằng ở `entities/listing.enums.ts`) |
| `services/listing-query.service.ts` | `findForAdmin(query)`: đếm + dữ liệu theo `API_Spec.md §1.5`, cùng `listingColumns` và `ListingPresenter.present` như `findMine`; tổng bằng 0 thì trả rỗng, không đọc tiếp |
| `controllers/listings.admin.controller.ts` | `@Get()` route 13; inject thêm `ListingQueryService`; Swagger `@ApiEnvelope` dạng danh sách, `400`, `401`, `403` |
| `test/listing-crud.infra-spec.ts` (hoặc file infra mới cùng helper) | Test 56–58 |
| `services/listing/openapi.json` | Xuất lại |

Không đổi: entity, migration, `listing.sql.ts`, gateway, `listing-internal.v1.yaml`. Tên file, hàm xác nhận bằng `reuse-scan` (developer Bước 2a).

## 2. Sơ đồ lớp

```mermaid
classDiagram
    class ListingCommandService {
      +create(ownerId, dto) Listing
      +update(ownerId, id, dto) Listing
      +hide(ownerId, id)
      +unhide(ownerId, id)
      +softDelete(ownerId, id)
    }
    class ListingQueryService {
      +search(query) Paginated~ListingSummaryDto~
      +findPublic(id) Listing
      +findMine(ownerId, page) Paginated
      +snapshot(id) ListingSnapshot
    }
    class ListingHoldService {
      +hold(id, depositId, heldUntil) HoldResult
      +changeStatus(id, depositId, target) Listing
    }
    class ListingImageService {
      +createUploadUrl(ownerId, id, contentType) UploadUrl
      +confirm(ownerId, id, key) ListingImage
    }
    ListingImageService --> StorageService
```

`ListingHoldService.changeStatus` chứa bảng chuyển hợp lệ như một hằng số, mỗi chuyển là một `UPDATE ... WHERE status = <từ> AND held_by_deposit_id = $depositId`.

## 3. Test bắt buộc

| # | Tình huống | Mong đợi |
|---|---|---|
| 1 | Người không phải chủ sửa tin | `403 LISTING_NOT_OWNER` (Báo cáo T04) |
| 2 | Xóa tin `HELD` hoặc `DEPOSITED` | `409`, không xóa (Báo cáo T18) |
| 3 | Tạo tin | `PENDING_REVIEW`, không xuất hiện ở tìm kiếm |
| 4 | Tìm trong bán kính 2 km trên **fixture** của test (tin tọa độ thật ở Hà Nội có khoảng cách biết trước + ~5.000 tin ngẫu nhiên, đã `ANALYZE`); seed chạy lại `EXPLAIN` ở T2.4 | Đúng tập, đúng thứ tự `distance`, `distanceM` đúng; `EXPLAIN` dùng `ix_listings_location` (Báo cáo T05) |
| 5 | Giữ chỗ tin `AVAILABLE` | `HELD`, `held_until` đúng |
| 6 | Giữ chỗ tin `HELD` còn hạn hoặc `HIDDEN` | `409 LISTING_NOT_AVAILABLE` (Báo cáo T06) |
| 7 | 50 lời giữ chỗ đồng thời, Postgres thật | Đúng một `200` |
| 8 | Giữ chỗ lại cùng `depositId` | `200`, không đổi |
| 9 | Giữ chỗ tin `HELD` đã quá `held_until` | `200` cho đơn mới |
| 10 | Mỗi chuyển ở bảng §2.2, gọi hai lần (kể cả đích `AVAILABLE`, §2.2 idempotent) | Lần hai `200`, không đổi |
| 11 | Chuyển với `depositId` khác, dựng trên tin `HELD` và tin `DEPOSITED` thuộc đơn khác; cặp không có trong bảng | `409 LISTING_INVALID_STATUS` kèm `details { current, target }`; tin không đổi |
| 12 | Ảnh vượt kích thước | `400 LISTING_IMAGE_INVALID`, key không lưu, `deleteObject` được gọi |
| 13 | Xác nhận lại cùng `key` | `200` kèm ảnh đã có, không thêm dòng, không đổi `approval_status` |
| 14 | Sửa tin `REJECTED` (bất kỳ trường) hoặc thêm ảnh | `PENDING_REVIEW`, xóa `reject_reason` |
| 15 | Sửa tin `APPROVED`: `title` → `PENDING_REVIEW`; `priceVnd` → giữ `APPROVED` | Theo bảng §1.1 API_Spec |
| 16 | Hai lần xác nhận ảnh đồng thời khi còn một chỗ | Đúng một `201`, tin không vượt 10 ảnh |
| 17 | `deleteObject` lỗi khi ảnh không hợp lệ | Vẫn `400 LISTING_IMAGE_INVALID`, ghi log `warn` |
| 18 | Tìm kiếm: từng bộ lọc (giá, diện tích, `cityId`, `districtId` (v1.5), tiện ích, `available`), sắp xếp, phân trang | Đúng tập và thứ tự; không có tin `PENDING_REVIEW`, `REJECTED`, đã xóa, `HIDDEN`; `pageSize` > 50 → `400`; `coverImageUrl` đúng, `null` khi chưa có ảnh (nốt phần "tìm kiếm" của test 3) |
| 19 | Query sai: `lat` không có `lng`, `radiusKm` thiếu `lat/lng`, `radiusKm` ≤ 0 hoặc > 50, `sort=distance` thiếu `lat/lng`, `minPrice > maxPrice`, tiện ích lạ | `400 VALIDATION_FAILED`. Có `lat/lng` không `radiusKm` → không lọc bán kính, vẫn có `distanceM` |
| 20 | Bản chụp nội bộ (route a) | Trả cả tin `HIDDEN`, `PENDING_REVIEW`; tin đã xóa hoặc không có → `404`; response khớp `listing-internal.v1.yaml` |
| 21 | Mọi response của 3 API nội bộ (`200`, `400`, `404`, `409`) | Khớp ví dụ trong `listing-internal.v1.yaml` (`expectResponseMatchesOpenApi`) |
| 22 | v1.5: tạo tin với cặp `cityId`/`districtId` đúng | `201`; response có `cityId`, `city` (tên), `districtId`, `district` (tên); DB lưu id |
| 23 | v1.5: tạo hoặc sửa với `districtId` của tỉnh khác, id không có; sửa chỉ gửi một trong hai; gửi `city`/`district` chuỗi | `400 VALIDATION_FAILED`, `details` đúng trường; tin không đổi |
| 24 | v1.5: sửa `cityId`/`districtId` của tin `APPROVED` | `PENDING_REVIEW` (bảng §1.1 API_Spec) |
| 25 | v1.5: migration `1733300000000` trên tin có tên khớp, tin không khớp danh mục (có ảnh), tin đã xóa mềm không khớp; rồi `down` | Khớp → có id, cột `NOT NULL`; không khớp → tin và ảnh bị xóa; `down` khôi phục cột chuỗi đúng tên cho tin còn lại |
| 26 | v1.5: số truy vấn tạo, sửa, chi tiết, tìm kiếm | Theo `Processing_Flow.md §5` (log `query`) |

| 27 | v2.0: tạo tin không gửi `listingType` | `201`, `listingType = RENT`, cọc như cũ |
| 28 | v2.0: tạo tin `SALE` không gửi `depositAmountVnd` | `201`, `listingType = SALE`, `depositAmountVnd = null` |
| 29 | v2.0: tạo tin `SALE` có `depositAmountVnd`; tạo tin `RENT` thiếu `depositAmountVnd`; `listingType` lạ | `400 VALIDATION_FAILED`, `details` đúng trường |
| 30 | v2.0: sửa tin gửi `listingType`; sửa tin `SALE` gửi `depositAmountVnd` | `400 VALIDATION_FAILED`; tin không đổi |
| 31 | v2.0: giữ chỗ tin `SALE` `APPROVED`, `AVAILABLE` | `409 LISTING_NOT_AVAILABLE`, tin vẫn `AVAILABLE` |
| 32 | v2.0: tìm kiếm `listingType=SALE`, `RENT`, không có, giá trị lạ | Đúng tập; lạ → `400` |
| 33 | v2.0: bản chụp nội bộ tin `SALE` | `listingType = SALE`, `depositAmountVnd = null`; khớp `listing-internal.v1.yaml` |
| 34 | v2.0: migration `1733400000000` trên tin có sẵn; rồi `down` khi có tin `SALE` | Tin cũ `RENT`, cọc giữ; CHECK chặn `SALE` có cọc và `RENT` không cọc; `down` xóa tin `SALE` và ảnh, khôi phục `NOT NULL` |

| 35 | v2.1: tạo tin có `bedrooms`, `bathrooms`; tạo tin không gửi | `201`; response và DB đúng số; không gửi → `null` |
| 36 | v2.1: `bedrooms`/`bathrooms` âm, > 50, thập phân, chuỗi | `400 VALIDATION_FAILED`, `details` đúng trường; không tạo |
| 37 | v2.1: sửa số phòng của tin `APPROVED`; sửa về `null` | Giữ `APPROVED`; `null` xóa số đã khai |
| 38 | v2.1: tìm kiếm `minBedrooms`, `minBathrooms` (gồm biên, tin `NULL`), giá trị sai | Đúng tập (`>=`, loại `NULL`); sai → `400`; kết quả có hai trường |
| 39 | v2.1: migration `1733500000000` trên tin có sẵn; CHECK; rồi `down` | Tin cũ `NULL`; CHECK chặn `-1`, `51`; có hai index; `down` bỏ cột và index |

| 40 | v2.2: `depositOf` (unit) với 500 000, 2 344 999, 2 345 000, 3 500 000, `MAX_SAFE_INTEGER` | 50 000, 234 000, 235 000, 350 000; số nguyên, không sai số thực |
| 41 | v2.2: tạo tin `RENT` không gửi cọc (giá 3 500 000; giá đúng 500 000) | `201`, `depositAmountVnd` 350 000; 50 000; DB đúng số |
| 42 | v2.2: tạo hoặc sửa tin gửi `depositAmountVnd` (tin `RENT`, tin `SALE`, giá trị `null`) | `400 VALIDATION_FAILED`, `field: depositAmountVnd`; không tạo, tin không đổi |
| 43 | v2.2: tạo tin `RENT` giá 499 999; tạo tin `SALE` giá 1 | `RENT`: `400 VALIDATION_FAILED` `field: priceVnd`, không tạo. `SALE`: `201`, cọc `null` |
| 44 | v2.2: sửa `priceVnd` tin `RENT` `APPROVED`; sửa trường khác không có `priceVnd`; sửa `priceVnd` 499 999; sửa `priceVnd` tin `SALE` về 1 | Cọc tính lại, giữ `APPROVED`; cọc không đổi; `400` `priceVnd` sau `404`/`403`, tin không đổi; `200`, cọc `null` |
| 45 | v2.2: bản chụp nội bộ (route a) sau khi sửa giá | `depositAmountVnd` là số mới; khớp `listing-internal.v1.yaml` |
| 46 | v2.2: migration `1733600000000` trên tin `RENT` (kể cả xóa mềm) và `SALE`; có tin `RENT` < 500 000; CHECK; `down` | Cọc `RENT` = 10% giá, `SALE` giữ `null`, `updated_at` không đổi; có tin < 500 000 → lỗi, dữ liệu không đổi; CHECK chặn `INSERT` tin `RENT` 499 999; `down` bỏ CHECK |
| 47 | v2.2: seed 30 tin; số truy vấn tạo, sửa | Cọc seed = `depositOf(priceVnd)`; số truy vấn theo `Processing_Flow.md §5` (không tăng) |

| 48 | v2.3: `HoldReleaseJob.runOnce` (unit, DataSource giả) | Một truy vấn, tham số khoảng đệm đúng; trả số tin và id; log `warn` khi ≥ 1 tin, không log khi 0 |
| 49 | v2.3: `IntervalJob` (unit) | `0` không đăng ký lịch; lượt trước chưa xong thì bỏ lượt mới; lỗi chỉ log `warn`, lượt sau vẫn chạy |
| 50 | v2.3: biến môi trường (unit) | Mặc định 60000, 300; đệm < 60, chu kỳ âm hoặc > 3600000 → lỗi khởi động |
| 51 | v2.3: tin `HELD` mồ côi quá `held_until` hơn đệm (Postgres thật) | `AVAILABLE`, `held_until`, `held_by_deposit_id` `NULL`, `version + 1`; kết quả có `id` và `oldDepositId` |
| 52 | v2.3: tin `HELD` quá hạn dưới đệm; `HELD` còn hạn; `DEPOSITED`; `HIDDEN`; tin `HELD` đã xóa mềm | Không đổi gì (`version` giữ) |
| 53 | v2.3: sau khi job nhả: đổi trạng thái đích `AVAILABLE` với `depositId` cũ; đích `DEPOSITED`; giữ chỗ đơn mới | `200`; `409 LISTING_INVALID_STATUS`; `200` (`HELD` mới) — C28 không còn kẹt |
| 54 | v2.3: migration `1733700000000`; số truy vấn mỗi lượt | Index `ix_listings_held_until` có điều kiện `status = 'HELD'`; `down` bỏ index; 1 truy vấn mỗi lượt |
| 55 | v2.4: `ListAdminListingsQuery` (unit) với `approvalStatus` hợp lệ, giá trị lạ, chữ thường; `pageSize` 51 | Hợp lệ qua; còn lại lỗi trường tương ứng |
| 56 | v2.4: route 13 không lọc (Postgres thật): tin của hai chủ trọ ở ba trạng thái duyệt, một tin `HIDDEN`, một tin đã xóa mềm | `200`; đủ tin chưa xóa của cả hai chủ trọ (kể cả `HIDDEN`), không có tin đã xóa; thứ tự `created_at DESC, id DESC`; `meta.total` đúng; tin `REJECTED` có `rejectReason` |
| 57 | v2.4: route 13 lọc `PENDING_REVIEW`, `APPROVED`, `REJECTED`; trang 2 với `pageSize` 1; trang vượt quá dữ liệu; không có tin khớp (unit, `ListingQueryService.findForAdmin`) | Chỉ tin đúng trạng thái; `PENDING_REVIEW` cũ nhất trước (`created_at ASC, id ASC`); phân trang đúng; trang vượt quá → `200`, `data` rỗng; không có tin khớp → `total` 0, 1 truy vấn |
| 58 | v2.4: route 13 không token; token `LANDLORD`, `TENANT`; `approvalStatus=FOO`, `pageSize=51`, tham số lạ; số truy vấn | `401`; `403 FORBIDDEN_ROLE`; `400 VALIDATION_FAILED`; đúng 3 truy vấn, không tính câu quét `outbox_events` của `OutboxRelay` (tech-debt #26) (`Processing_Flow.md §5`) |

## 4. Đã chốt

Xem `API_Spec.md §7` (2026-11-16, 2026-11-19, 2026-11-20, 2026-11-29, 2026-11-30 — C33 và C28, 2026-12-02 — C48).
