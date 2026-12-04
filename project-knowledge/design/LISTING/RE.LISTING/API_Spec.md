# RE.LISTING — Đặc tả API

| | |
|---|---|
| **Mã chức năng** | `RE.LISTING` — sản phẩm của chủ trọ, duyệt, ảnh, tìm kiếm, giữ chỗ nguyên tử |
| **Service** | `listing` (cổng 3002) |
| **Quy tắc** | BR-03, BR-04 (v2.2), BR-05, BR-06, BR-09 (v2.3), BR-14 |
| **Quyết định** | ADR-0010 (gộp sản phẩm vào listing), ADR-0016 (S3 trên Cloudflare R2, thay ADR-0007) |
| **CSDL** | `listing_db` / `listing_user` (PostGIS, pgcrypto); S3 bucket `listing-images` |
| **Chủ sở hữu / Cập nhật / Phiên bản** | hoang.lv — 2026-12-04 — v2.5 (v1.5: C25; v2.0 `listingType`: C31, v2.1 `bedrooms`/`bathrooms`: C32 — A chốt 2026-11-30; v2.2 tiền cọc tự tính: C33; v2.3 job nhả giữ chỗ mồ côi: C28; v2.4 danh sách tin cho quản trị viên: C48; v2.5 trả phòng `RENTED → AVAILABLE`: B 2026-12-04 — `implementation/van-de-can-quyet-dinh.md`) |

> Báo cáo v2 Bảng 3.8 chỉ liệt kê **thao tác**. Đường dẫn chốt 2026-11-12 (A6); tên trường, giá trị chốt 2026-11-16.

## 1. API công khai

| # | Method, đường dẫn | Quyền | Thao tác (Bảng 3.8) |
|---|---|---|---|
| 1 | `POST /api/v1/listings` | landlord | Thêm sản phẩm, `approvalStatus = PENDING_REVIEW`, `status = AVAILABLE` |
| 2 | `PATCH /api/v1/listings/:id` | landlord, chủ sở hữu | Sửa |
| 3 | `POST /api/v1/listings/:id/hide` | landlord, chủ sở hữu | Ẩn: `AVAILABLE → HIDDEN` |
| 4 | `POST /api/v1/listings/:id/unhide` | landlord, chủ sở hữu | Hiện: `HIDDEN → AVAILABLE` |
| 5 | `DELETE /api/v1/listings/:id` | landlord, chủ sở hữu | Xóa mềm (`deleted_at`) |
| 6 | `GET /api/v1/listings/mine` | landlord | Sản phẩm của tôi, kèm trạng thái duyệt và trạng thái BĐS |
| 7 | `POST /api/v1/listings/:id/images/upload-url` | landlord, chủ sở hữu | Presigned PUT; service đặt key |
| 8 | `POST /api/v1/listings/:id/images` | landlord, chủ sở hữu | Xác nhận key đã tải; `HeadObject` kiểm kích thước |
| 9 | `POST /api/v1/admin/listings/:id/approve` | admin | Duyệt |
| 10 | `POST /api/v1/admin/listings/:id/reject` | admin | Từ chối, lý do bắt buộc |
| 11 | `GET /api/v1/listings` | public | Tìm kiếm, lọc, bán kính, phân trang; chỉ tin `APPROVED`, chưa xóa, không `HIDDEN` |
| 12 | `GET /api/v1/listings/:id` | public | Chi tiết; `404` nếu không có, chưa duyệt, đã xóa |
| 13 | `GET /api/v1/admin/listings` | admin | **v2.4 (C48).** Danh sách tin mọi chủ trọ kèm trạng thái duyệt, lọc `approvalStatus`, phân trang (§1.5) |

Route 13 không có trong Báo cáo v2 Bảng 3.8; thêm để quản trị viên có hàng chờ duyệt (UC-LST-02, FR08). Gateway đã định tuyến `/api/v1/admin/listings/*` tới listing với quyền `admin` (`RE.GATEWAY/API_Spec.md §2` dòng 6), không sửa gateway.

### 1.1 Trường sản phẩm (route 1, 2)

| Trường | Kiểu | Ràng buộc |
|---|---|---|
| `listingType` | string | **v2.0.** `RENT` (cho thuê), `SALE` (cần bán). Tùy chọn ở route 1, mặc định `RENT`. **Không sửa được** ở route 2 (gửi → `400 VALIDATION_FAILED`, trường lạ); muốn đổi thì đăng tin mới (người dùng chốt 2026-11-29) |
| `title` | string | 5–200 ký tự |
| `description` | string | Tùy chọn, ≤ 5000 ký tự (chốt 2026-11-20) |
| `propertyType` | string | `ROOM` (phòng trọ), `APARTMENT` (căn hộ chung cư), `HOUSE` (nhà nguyên căn) |
| `priceVnd` | int | > 0. `RENT`: giá thuê tháng, **≥ 500.000** (v2.2, BR-04; nhỏ hơn → `400 VALIDATION_FAILED`, `field: priceVnd`); `SALE` (v2.0): giá bán, chỉ cần > 0 |
| `depositAmountVnd` | int \| null | **Chỉ đọc (v2.2, C33).** Không nhận ở route 1, 2: gửi (kể cả `null`, mọi loại tin) → `400 VALIDATION_FAILED`, `field: depositAmountVnd` (trường lạ). `RENT`: service tính theo "Tiền cọc tự tính" bên dưới (BR-04). `SALE` (v2.0): `null` |
| `areaM2` | number | > 0 |
| `bedrooms` | int \| null | **v2.1.** Số phòng ngủ, `0..50` (`0` = studio, không có phòng ngủ riêng). Tùy chọn ở route 1, 2; không gửi hoặc `null` → `null` (chưa khai). Route 2 gửi `null` → xóa số đã khai (người dùng chốt 2026-11-29) |
| `bathrooms` | int \| null | **v2.1.** Số phòng tắm, `0..50`. Như `bedrooms` |
| `address` | string | Bắt buộc khi tạo (route 1), ≤ 300 (chốt 2026-11-20) |
| `cityId`, `districtId` | UUID | **v1.5**, thay `city`, `district` dạng chuỗi. Bắt buộc khi tạo (route 1); route 2 gửi **cả hai** hoặc không gửi. `districtId` phải thuộc `cityId` trong danh mục `RE.LOCATION/API_Spec.md §6` (§1.2 mục 2a). Gửi `city`, `district` → `400 VALIDATION_FAILED` (trường lạ) |
| `amenities` | string[] | Mã trong danh mục cố định: `AIR_CONDITIONER`, `WATER_HEATER`, `WASHING_MACHINE`, `FRIDGE`, `WIFI`, `PARKING`, `ELEVATOR`, `PRIVATE_BATHROOM`, `BALCONY`, `FURNISHED`, `PET_ALLOWED`; mã lạ → `400 VALIDATION_FAILED` |
| `lat`, `lng` | number | WGS84 |

Sửa giá (tiền cọc tính lại theo, v2.2) không ảnh hưởng đơn đã tạo (rental giữ bản chụp). Duyệt lại khi sửa (chốt 2026-11-16, bổ sung 2026-11-19):

| Trạng thái duyệt | Sửa gì | Kết quả |
|---|---|---|
| `APPROVED` | `title`, `description`, `propertyType`, `address`/`cityId`/`districtId`, `lat`/`lng`, hoặc thêm ảnh (route 8) | `PENDING_REVIEW`, xóa `reviewed_*` |
| `APPROVED` | `priceVnd` (tiền cọc tính lại, v2.2), `areaM2`, `bedrooms`, `bathrooms` (v2.1), `amenities` | Giữ `APPROVED` |
| `REJECTED` | **Bất kỳ** trường nào, hoặc thêm ảnh | `PENDING_REVIEW` (nộp lại), xóa `reject_reason`, `reviewed_*` |
| `PENDING_REVIEW` | Bất kỳ | Giữ `PENDING_REVIEW` |

Quy tắc "giá, cọc, diện tích, số phòng, tiện ích không duyệt lại" chỉ áp cho tin `APPROVED` (số phòng xếp cùng nhóm diện tích, v2.1).

**Tin `SALE` (v2.0, C31).** Hệ thống chỉ nhận đặt cọc cho tin `RENT`. Tin `SALE` đi đúng luồng tạo, duyệt, ảnh, ẩn/hiện, xóa, tìm kiếm như tin `RENT`, nhưng **không giữ chỗ được** (§2.1) nên không có đơn đặt cọc; `status` của tin `SALE` chỉ là `AVAILABLE` hoặc `HIDDEN`. Giao diện dựa vào `listingType` để ẩn nút đặt cọc; liên hệ người bán làm sau qua `RE.CHAT` (ngoài phạm vi v2.0). Trạng thái "đã bán" chưa có `[cần xác nhận]`.

**Tiền cọc tự tính (v2.2, C33, BR-04).** Chỉ tin `RENT`. Service tính `depositAmountVnd = round(priceVnd / 10 000) × 1 000` (10% giá thuê tháng, làm tròn tới 1.000 đ, phần `.5` làm tròn lên): chia `priceVnd` cho 10 000 rồi `Math.round`, nhân 1 000; không nhân `0,1`. Phần lẻ đúng `.5` (dư 5 000) biểu diễn chính xác nên làm tròn đúng; test 40 phủ các biên:

- Route 1: tính từ `priceVnd` của body, ghi cùng câu `INSERT`.
- Route 2: body có `priceVnd` và tin đã lưu là `RENT` → tính lại, ghi `deposit_amount_vnd` cùng câu `UPDATE` với `price_vnd`. Body không có `priceVnd` → cọc giữ nguyên.
- Giá tối thiểu 500.000 đ nên cọc tối thiểu 50.000 đ (payOS đã chạy giao dịch thật 2.000 đ ở T3.4a, không chặn).

| `priceVnd` | `depositAmountVnd` |
|---|---|
| 500 000 | 50 000 |
| 2 344 999 | 234 000 |
| 2 345 000 | 235 000 |
| 3 500 000 | 350 000 |
| 499 999 | `400`, không tạo/không sửa |

### 1.2 Thứ tự kiểm tra (route 2–5, 7–8; route 1 chỉ có mục 2a)

| # | Điều kiện | Kết quả |
|---|---|---|
| 1 | Không có hoặc đã xóa | `404 LISTING_NOT_FOUND` |
| 2 | `owner_id ≠ sub` | `403 LISTING_NOT_OWNER` (BR-03, Báo cáo T04) |
| 2b | Route 2 (v2.2): tin đã lưu là `RENT` và body có `priceVnd < 500 000`. Kiểm trên dòng đã đọc ở mục 1, **trước** 2a (không tốn truy vấn). Route 1 kiểm ở DTO (`listingType` có trong body), trước mọi truy vấn, **cùng thông báo** | `400 VALIDATION_FAILED`, `details: [{ field: "priceVnd", errors: ["Giá thuê tối thiểu 500.000 đ"] }]`. Không thêm mã lỗi |
| 2a | Route 1, 2 (v1.5): có `cityId`/`districtId` mà không có dòng `districts` với `id = districtId AND city_id = cityId` | `400 VALIDATION_FAILED`, `details: [{ field: "districtId", errors: ["Quận/huyện không thuộc tỉnh/thành đã chọn"] }]`. Không thêm mã lỗi (`RE.LOCATION/API_Spec.md §4`) |
| 3 | Route 5: `status ∈ {HELD, DEPOSITED}` | `409 LISTING_HAS_ACTIVE_DEPOSIT` (BR-03, Báo cáo T18) |
| 4 | Route 3: `status ≠ AVAILABLE` | `409 LISTING_INVALID_STATUS` |
| 5 | Route 7: `contentType` ngoài `LISTING_IMAGE_TYPES` | `400 LISTING_IMAGE_INVALID` |
| 6 | Route 8: `key` không thuộc tin này (sai tiền tố `listings/{id}/` hoặc sai dạng), object không tồn tại, vượt `LISTING_IMAGE_MAX_BYTES`, hoặc `Content-Type` không thuộc `LISTING_IMAGE_TYPES` | `400 LISTING_IMAGE_INVALID`. Object có trên S3 nhưng không hợp lệ thì service gọi `deleteObject`; lỗi khi xóa chỉ ghi log `warn`, không đổi kết quả. Key không lưu |
| 7 | Route 8: `key` đã có trong `listing_images` của tin này | `200` kèm ảnh đã có (idempotent), không đổi trạng thái duyệt |
| 8 | Route 7, 8: tin đã có 10 ảnh | `409 LISTING_IMAGE_LIMIT_REACHED` (route 8 kiểm sau mục 7, nên gọi lại cùng key khi đã đủ 10 vẫn `200`) |

### 1.3 Tìm kiếm (route 11)

Query: `listingType` (v2.0), `minPrice`, `maxPrice`, `minArea`, `maxArea`, `minBedrooms`, `minBathrooms` (v2.1), `cityId`, `districtId` (v1.5, thay `district`), `amenities` (mọi tiện ích phải có), `available` (chỉ `AVAILABLE`), `lat` + `lng` + `radiusKm`, `page`, `pageSize`, `sort` (`price_asc`, `price_desc`, `newest` mặc định, `distance` chỉ khi có `lat/lng`); `pageSize` mặc định 20, tối đa 50. Có `lat/lng/radiusKm` thì dùng `ST_DWithin` trên `geography` (index GiST, Báo cáo T05).

Ngữ nghĩa chi tiết (chốt 2026-11-20; sai bất kỳ điều nào → `400 VALIDATION_FAILED`):

| Tham số | Kiểu, ràng buộc | Ghi chú |
|---|---|---|
| `listingType` | `RENT` hoặc `SALE` (v2.0) | So khớp `listings.listing_type`. Không có: trả cả hai loại. Giá trị lạ → `400` |
| `minPrice`, `maxPrice` | số nguyên ≥ 0 | Lọc `price_vnd`, gồm cả hai đầu. `minPrice > maxPrice` → `400` |
| `minArea`, `maxArea` | số ≥ 0 | Lọc `area_m2`, gồm cả hai đầu. `minArea > maxArea` → `400` |
| `minBedrooms`, `minBathrooms` | số nguyên `0..50` (v2.1) | Lọc `bedrooms >= $n`, `bathrooms >= $n`. Tin chưa khai (`NULL`) **bị loại** khi có bộ lọc tương ứng. Không có: không lọc. Sai kiểu, ngoài khoảng → `400` |
| `cityId` | UUID (v1.5) | So khớp `listings.city_id`. Id không có trong danh mục → kết quả rỗng, không lỗi |
| `districtId` | UUID (v1.5, thay `district` chuỗi) | So khớp `listings.district_id`. Có cả `cityId` mà quận không thuộc tỉnh → kết quả rỗng, không lỗi. Gửi `district` → `400` (tham số lạ) |
| `amenities` | CSV, ví dụ `WIFI,PARKING` | Mã trong danh mục §1.1; mã lạ → `400`. Tin phải có **mọi** mã (`amenities @> $1`) |
| `available` | `true` hoặc `false` | `true` chỉ tin `status = AVAILABLE`. Không có hoặc `false`: không lọc thêm, trả `AVAILABLE`, `HELD`, `DEPOSITED`, `RENTED`; luôn loại `HIDDEN` |
| `lat`, `lng` | số, `-90..90` và `-180..180` | **Phải đi cùng nhau**; thiếu một → `400`. Có cả hai thì response có `distanceM` và `sort=distance` hợp lệ |
| `radiusKm` | số, `0 < radiusKm ≤ 50` | Chỉ hợp lệ khi có `lat` và `lng`; thiếu `lat/lng` → `400`. Có `lat/lng` mà không có `radiusKm` → **không lọc bán kính** (vẫn trả `distanceM`, vẫn cho `sort=distance`) |
| `sort` | `newest` (mặc định), `price_asc`, `price_desc`, `distance` | `distance` thiếu `lat/lng` → `400` |
| `page`, `pageSize` | `PageQueryDto` | 1 và 20, tối đa 50 |

Thứ tự (luôn có khóa phụ ổn định, `non-functional-standards.md §1`): `newest` = `created_at DESC, id DESC`; `price_asc` = `price_vnd ASC, created_at DESC, id DESC`; `price_desc` = `price_vnd DESC, created_at DESC, id DESC`; `distance` = khoảng cách tăng dần, rồi `id`.

Điều kiện nền (mọi lần gọi): `approval_status = 'APPROVED' AND deleted_at IS NULL AND status <> 'HIDDEN'`.

### 1.4 Request và response (T2.2 chốt 2026-11-19; route 11 chốt 2026-11-20)

**`ListingDto`** (response của route 1–4, 6, 9, 10, 12, 13; camelCase):

| Trường | Ghi chú |
|---|---|
| `id`, `ownerId` | |
| `listingType` | v2.0, `RENT` hoặc `SALE` |
| `title`, `description`, `propertyType`, `priceVnd`, `depositAmountVnd`, `areaM2`, `bedrooms`, `bathrooms`, `address`, `amenities`, `lat`, `lng` | như §1.1; `lat`/`lng` đọc từ `location`; `depositAmountVnd` là `null` khi `SALE` (v2.0), là số tự tính khi `RENT` (v2.2); `bedrooms`, `bathrooms` là `null` khi chưa khai (v2.1) |
| `cityId`, `districtId`, `city`, `district` | v1.5. `city`, `district` là **tên** đọc bằng truy vấn con theo PK tới `cities`, `districts` trong cùng câu (không lưu ở `listings`). Luôn có giá trị (cột `NOT NULL`, §6.1) |
| `status`, `approvalStatus` | |
| `rejectReason` | `null` khi chưa bị từ chối |
| `images` | `[{ id, url, sortOrder }]` xếp theo `sortOrder`, `createdAt`; `url` là presigned GET (`S3_PRESIGN_TTL_SECONDS`), DB chỉ lưu `object_key` |
| `createdAt`, `updatedAt` | ISO 8601 UTC |

Không trả `version`, `held_until`, `held_by_deposit_id`, `reviewed_by`, `reviewed_at`.

| Route | Request | Response |
|---|---|---|
| 1 | Body: bắt buộc `title`, `propertyType`, `priceVnd`, `areaM2`, `address`, `cityId`, `districtId`, `lat`, `lng`; không nhận `depositAmountVnd` (v2.2, service tự tính; gửi → `400`); tùy chọn `listingType` (mặc định `RENT`, v2.0), `bedrooms`, `bathrooms` (v2.1, mặc định `null`), `description` (≤ 5000), `amenities` (mặc định `[]`, không trùng) | `201 ListingDto` |
| 2 | Body: mọi trường của route 1 **trừ `listingType`** (v2.0), tùy chọn từng trường, ít nhất một trường; không nhận `depositAmountVnd` (v2.2); tin `RENT` có `priceVnd` → cọc tính lại; `lat` và `lng` đi cùng nhau; `cityId` và `districtId` đi cùng nhau (v1.5) | `200 ListingDto` |
| 3, 4 | Không body | `200 ListingDto` |
| 5 | Không body | `204` |
| 6 | Query `page`, `pageSize` (20, tối đa 50); sắp `created_at DESC, id DESC`; gồm tin `PENDING_REVIEW`, `APPROVED`, `REJECTED`, `HIDDEN`, không gồm tin đã xóa | `200` danh sách `ListingDto`, `meta` phân trang |
| 7 | Body `{ contentType }` thuộc `LISTING_IMAGE_TYPES` | `200 { uploadUrl, key, expiresInSeconds }`; key `listings/{id}/{uuid}.{ext}`; client `PUT` với đúng `Content-Type` |
| 8 | Body `{ key }` | `201 { id, url, sortOrder }`; key đã có: `200` cùng dạng (mục 7 của §1.2) |
| 9 | Không body | `200 ListingDto`, `approvalStatus = APPROVED`, `reject_reason = NULL` |
| 10 | Body `{ reason }` 1–500 ký tự | `200 ListingDto`, `approvalStatus = REJECTED` |
| 12 | Không | `200 ListingDto` của tin `APPROVED`, chưa xóa. **Tin `HIDDEN` vẫn được trả** (chỉ tìm kiếm, route 11, loại tin `HIDDEN`); `404` khi không có, chưa duyệt hoặc đã xóa |
| 13 | Query `approvalStatus` (tùy chọn), `page`, `pageSize` (§1.5) | `200` danh sách `ListingDto`, `meta` phân trang (v2.4) |

Giới hạn trường theo DDL §6: `address` ≤ 300, `cityId`, `districtId` là UUID, `areaM2` ≤ 999999.99, `bedrooms`, `bathrooms` `0..50` (v2.1), `lat` -90..90, `lng` -180..180.

**`ListingSummaryDto`** (response của route 11; camelCase). Là bản gọn của `ListingDto` cho trang kết quả, để số truy vấn không tăng theo số tin (`Processing_Flow.md §5`):

| Trường | Ghi chú |
|---|---|
| `id`, `ownerId` | |
| `listingType`, `title`, `propertyType`, `priceVnd`, `depositAmountVnd`, `areaM2`, `bedrooms`, `bathrooms`, `address`, `cityId`, `city`, `districtId`, `district`, `amenities`, `lat`, `lng` | như `ListingDto` (`listingType` v2.0; `depositAmountVnd` `null` khi `SALE`; `bedrooms`, `bathrooms` v2.1) |
| `status` | `AVAILABLE`, `HELD`, `DEPOSITED` hoặc `RENTED` (không bao giờ `HIDDEN`) |
| `coverImageUrl` | Presigned GET của ảnh có `sort_order` nhỏ nhất (rồi `created_at`, `id`); `null` khi tin chưa có ảnh |
| `distanceM` | Số nguyên, mét, làm tròn; **chỉ có khi** request có `lat` và `lng` |
| `createdAt` | ISO 8601 UTC |

Không có `description`, `images[]`, `approvalStatus`, `rejectReason`, `updatedAt` (xem chi tiết ở route 12). Route 11: `200` danh sách `ListingSummaryDto`, `meta` phân trang (`api-convention.md §4`).

### 1.5 Danh sách cho quản trị viên (route 13, v2.4, C48)

| Tham số | Kiểu, ràng buộc | Ghi chú |
|---|---|---|
| `approvalStatus` | `PENDING_REVIEW`, `APPROVED` hoặc `REJECTED` (`APPROVAL_STATUSES`) | Không có: trả cả ba. Giá trị lạ → `400 VALIDATION_FAILED` |
| `page`, `pageSize` | `PageQueryDto` | 1 và 20, tối đa 50 |

Tham số lạ → `400 VALIDATION_FAILED` (whitelist của template).

- **Phạm vi:** mọi tin chưa xóa mềm (`deleted_at IS NULL`) của mọi chủ trọ, mọi `status` (kể cả `HIDDEN`, `HELD`), cả `RENT` và `SALE`. Tin đã xóa không trả.
- **Thứ tự** (khóa phụ ổn định, `non-functional-standards.md §1`): `approvalStatus = PENDING_REVIEW` → `created_at ASC, id ASC` (hàng chờ, tin cũ nhất duyệt trước); còn lại (`APPROVED`, `REJECTED`, không lọc) → `created_at DESC, id DESC` như route 6.
- **Response:** `ListingDto` đầy đủ (§1.4), có `approvalStatus`, `rejectReason`, `ownerId`, `images` để quản trị viên xem trước khi duyệt; không thêm trường mới.
- **Lỗi:** `400 VALIDATION_FAILED` (query sai); `401` thiếu/sai token; `403 FORBIDDEN_ROLE` khi không phải `ADMIN` (`@Roles('ADMIN')` của `ListingsAdminController`, gateway cũng chặn). Không thêm mã lỗi.
- **Số truy vấn:** tối đa 3 (đếm, dữ liệu, ảnh của trang; `Processing_Flow.md §5`); tổng bằng 0 → 1. Không index mới: lọc `approval_status` dùng cột đầu của `ix_listings_search`, sắp xếp dùng `ix_listings_created` (quét xuôi hoặc ngược) — §6.
- Chỉ đọc: không `Idempotency-Key`, không sự kiện, không đổi API nội bộ.

## 2. API nội bộ

> **Xác thực (v1.7, ADR-0017):** mọi route ở mục này cần header `X-Internal-Token`; chỉ **rental** được gọi (`@InternalApi('rental')`). Thiếu hoặc sai token → `401 INTERNAL_AUTH_INVALID`; token của service khác → `403 INTERNAL_CALLER_FORBIDDEN`; service chưa cấu hình `INTERNAL_CALLER_TOKENS` → `503 INTERNAL_AUTH_NOT_CONFIGURED` (`RE.SERVICE_TEMPLATE/API_Spec.md §3a`, `contracts/openapi/`).

Hợp đồng: `contracts/openapi/listing-internal.v1.yaml` (viết lại ở T0.3, 2026-11-13). Hợp đồng là nguồn chi tiết cho request, response, example.

| # | Method, đường dẫn | Bên gọi | Kết quả |
|---|---|---|---|
| a | `GET /internal/listings/:id` | rental (S1) | Bản chụp: `id, ownerId, title, listingType, depositAmountVnd, status, approvalStatus` (đổi tên theo thuật ngữ, bỏ `landlordName`, `isPublished`, chốt 2026-11-13; v2.0 thêm `listingType`, `depositAmountVnd` là `null` khi `SALE`). Trả cả tin `HIDDEN` và chưa duyệt (rental tự xử lý); chỉ tin đã xóa mềm hoặc không có → `404 LISTING_NOT_FOUND` |
| b | `POST /internal/listings/:id/holds` | rental (S1) | Giữ chỗ. Body `{ depositId, heldUntil }`. `200 { status: 'HELD', heldUntil }`; `409 LISTING_NOT_AVAILABLE` (kể cả tin `SALE`, v2.0) |
| c | `PUT /internal/listings/:id/status` | rental (S1) | Đổi trạng thái theo đơn. Body `{ depositId, status }`, `status ∈ {AVAILABLE, DEPOSITED, RENTED}` |

### 2.1 Giữ chỗ (b) — BR-05, BR-06

Một câu lệnh:

```sql
UPDATE listings
SET status = 'HELD', held_until = $heldUntil, held_by_deposit_id = $depositId, version = version + 1
WHERE id = $id AND deleted_at IS NULL AND approval_status = 'APPROVED'
  AND listing_type = 'RENT'                       -- v2.0: tin SALE không nhận đặt cọc
  AND (status = 'AVAILABLE' OR (status = 'HELD' AND held_until < now()))
RETURNING status, held_until;
```

| Kết quả | Response |
|---|---|
| 1 dòng | `200` |
| 0 dòng, nhưng `held_by_deposit_id = depositId` và `status = HELD` | `200` (gọi lại cùng đơn) |
| 0 dòng (gồm tin `SALE`, v2.0) | `409 LISTING_NOT_AVAILABLE`. Không thêm mã lỗi: tin `SALE` với rental cũng là "không nhận đặt cọc" |

`heldUntil` do rental sinh (`now + HOLD_TTL_SECONDS`); listing chỉ kiểm là chuỗi date-time hợp lệ, **không** thêm luật "phải ở tương lai" (chốt 2026-11-20). Câu `UPDATE` cũng đặt `updated_at = now()`.

Điều kiện `HELD AND held_until < now()` để chỗ giữ của một đơn không tạo được (listing đã `HELD` nhưng rental không nhận được trả lời) tự hết hiệu lực — đây là cách hiện thực câu "`held_until` vẫn bảo đảm chỗ được nhả khi hết hạn" ở Báo cáo §4.7.2 (A9). A9 chỉ chạy khi có lời giữ chỗ mới; saga của rental chặn bản chụp `HELD` ở bước 3, nên tin `HELD` mồ côi do `HoldReleaseJob` nhả (§2.3, v2.3, C28).

### 2.2 Đổi trạng thái (c)

Idempotent (chốt 2026-11-20). Khi câu `UPDATE` không khớp dòng nào, listing đọc lại tin rồi quyết định:

| Tình huống đọc lại | Kết quả |
|---|---|
| Không có tin hoặc đã xóa | `404 LISTING_NOT_FOUND` |
| Đích `DEPOSITED` hoặc `RENTED`, tin đã ở đích **và** `held_by_deposit_id = depositId` | `200`, không đổi |
| Đích `AVAILABLE`, tin đã `AVAILABLE` | `200` với **mọi** `depositId`, không đổi. Lý do: về `AVAILABLE` đã xóa `held_by_deposit_id`, nên lần gọi lại không còn kiểm được "cùng `depositId`"; rental retry bù trừ vẫn phải nhận `200` |
| Còn lại (cặp không có trong bảng, hoặc tin đang `HELD`/`DEPOSITED`/`RENTED` thuộc đơn **khác**, hoặc ở trạng thái khác) | `409 LISTING_INVALID_STATUS`, `details { current, target }` |

Mỗi chuyển là một `UPDATE ... WHERE id AND deleted_at IS NULL AND status = <từ> AND held_by_deposit_id = $depositId`, `version = version + 1`, `updated_at = now()`. API này **không** kiểm `approval_status`.

| Từ | Sang | Khi | Điều kiện |
|---|---|---|---|
| `HELD` | `AVAILABLE` | Hết hạn, bù trừ | `held_by_deposit_id = depositId` |
| `HELD` | `DEPOSITED` | Đơn `PAID` | như trên |
| `DEPOSITED` | `RENTED` | Đơn `RELEASED` | như trên |
| `DEPOSITED` | `AVAILABLE` | Đơn `REFUNDED` | như trên |
| `RENTED` | `AVAILABLE` | Trả phòng: chủ trọ xác nhận người thuê đã trả phòng (v2.5, `RE.DEPOSIT_LIFECYCLE` v1.4 route 10) | như trên |

Sai cặp → `409 LISTING_INVALID_STATUS`. Về `AVAILABLE` thì xóa `held_until`, `held_by_deposit_id`.

### 2.3 Nhả giữ chỗ mồ côi (`HoldReleaseJob`, v2.3, C28)

Tin `HELD` **mồ côi**: listing đã giữ chỗ (§2.1) nhưng rental không có đơn nào trỏ tới — rental nhận timeout ở lời giữ chỗ, ghi đơn lỗi rồi nhả chỗ cũng lỗi, hoặc rental tắt giữa hai bước (`RE.DEPOSIT_SAGA/API_Spec.md §1`). `HoldExpiryJob` của rental chỉ duyệt đơn của rental nên không thấy tin này; saga chặn bản chụp `HELD` ở bước 3 nên A9 (§2.1) không có lời giữ chỗ nào để chạy. Không xử lý thì tin kẹt `HELD` vĩnh viễn: không đặt cọc, không ẩn (route 3 cần `AVAILABLE`), không xóa (route 5 chặn `HELD`). Báo cáo §4.7.2 yêu cầu `held_until` bảo đảm chỗ được nhả, nên listing tự dọn.

Mỗi `LISTING_HOLD_RELEASE_INTERVAL_MS` (§5, mặc định 60 000; `0` tắt), **một câu**:

```sql
WITH o AS (
  SELECT id, held_by_deposit_id FROM listings
   WHERE status = 'HELD' AND deleted_at IS NULL
     AND held_until < now() - make_interval(secs => $grace))
UPDATE listings AS l
SET status = 'AVAILABLE', held_until = NULL, held_by_deposit_id = NULL,
    version = l.version + 1, updated_at = now()
FROM o
WHERE l.id = o.id AND l.status = 'HELD'
  AND l.held_until < now() - make_interval(secs => $grace)
  AND l.held_by_deposit_id IS NOT DISTINCT FROM o.held_by_deposit_id
RETURNING l.id, o.held_by_deposit_id AS "oldDepositId";
```

`$grace` = `LISTING_HOLD_RELEASE_GRACE_SECONDS` (mặc định 300). Điều kiện lặp lại trên `l` để Postgres đánh giá lại sau khi khóa dòng: lời giữ chỗ hoặc đổi trạng thái của rental chen vào cùng lúc thì dòng đó bị loại, không ghi chồng.

| Tình huống | Kết quả |
|---|---|
| `HELD`, quá `held_until` hơn khoảng đệm (mồ côi) | `AVAILABLE`, xóa `held_until`, `held_by_deposit_id`, `version + 1` |
| `HELD`, quá hạn chưa tới khoảng đệm | Không đổi: rental (`HoldExpiryJob`, 5 giây) tự xử lý đơn có thật |
| `HELD` còn hạn; `AVAILABLE`, `DEPOSITED`, `RENTED`, `HIDDEN`; tin đã xóa mềm | Không đổi |

**Vì sao có khoảng đệm.** Tại `held_until` listing không phân biệt tin mồ côi với tin có đơn đang được rental xử lý (hủy link rồi nhả, hoặc webhook `PAID` đang tới). Trong khoảng đệm, rental làm việc của nó; sau khoảng đệm, tin còn `HELD` là tin rental không quản. Link payOS tạo với `expiredAt = held_until` (`payment/clients/payos.client.ts`), nên sau hạn người thuê cũ không trả được vào link đó; tiền vẫn tới thì là "tiền đến muộn", hoàn 100% (BR-10). Đệm tối thiểu 60 giây (§5) để không cấu hình nhầm về 0.

**Sau khi job nhả**, rental gọi đổi trạng thái (§2.2) với `depositId` cũ: đích `AVAILABLE` → `200` (idempotent); đích `DEPOSITED` (webhook `PAID` trễ hơn khoảng đệm) → `409 LISTING_INVALID_STATUS`, rental coi là kết cục cuối (C20) — hạn chế đã biết, xử lý tay bằng hoàn tiền.

Log: lượt nhả ≥ 1 tin → `warn` kèm số tin, `id` tin và `oldDepositId` (bất thường cần xem); 0 tin → không log. Lỗi DB → `warn`, lượt sau chạy lại; lượt trước chưa xong thì bỏ lượt mới (`IntervalJob`). Không phát sự kiện (§3). Nhiều bản sao listing vẫn đúng vì câu `UPDATE` có điều kiện.

## 3. Sự kiện

Không phát, không nghe (Báo cáo v2 §4.2).

## 4. Catalog mã lỗi

| Mã | HTTP | Thông báo | Quy tắc | Nguồn |
|---|---|---|---|---|
| `LISTING_NOT_FOUND` | 404 | Không tìm thấy tin đăng | | Báo cáo, hợp đồng |
| `LISTING_NOT_AVAILABLE` | 409 | Bất động sản đang được người khác giữ chỗ | BR-05, BR-06, BR-14 | Báo cáo |
| `LISTING_NOT_OWNER` | 403 | Bạn không phải chủ tin đăng này | BR-03 | Đề xuất |
| `LISTING_HAS_ACTIVE_DEPOSIT` | 409 | Tin đang có đơn đặt cọc, không thể xóa | BR-03 | Đề xuất |
| `LISTING_INVALID_STATUS` | 409 | Không thể chuyển trạng thái tin | | Đề xuất |
| `LISTING_ALREADY_REVIEWED` | 409 | Tin đã được duyệt hoặc từ chối | | Đề xuất |
| `LISTING_IMAGE_INVALID` | 400 | Ảnh không hợp lệ hoặc vượt kích thước | | Đề xuất |
| `LISTING_IMAGE_LIMIT_REACHED` | 409 | Tin đã đủ 10 ảnh | | Chốt 2026-11-16 |

## 5. Biến môi trường

| Biến | Mặc định dev | Ý nghĩa |
|---|---|---|
| `INTERNAL_CALLER_TOKENS` | (bắt buộc) | Bên được gọi API nội bộ: `rental:<token>`; compose ghép từ `INTERNAL_TOKEN_RENTAL` của `.env` gốc (ADR-0017) |
| `PORT` | `3002` | |
| `DATABASE_URL` | `postgres://listing_user:…@localhost:5433/listing_db` | |
| `S3_*`, `S3_BUCKETS` | `listing-images` | |
| `LISTING_IMAGE_MAX_BYTES` | `5242880` (5 MB) | |
| `LISTING_IMAGE_MAX_COUNT` | `10` | Số ảnh tối đa mỗi tin |
| `LISTING_IMAGE_TYPES` | `image/jpeg,image/png,image/webp` | |
| `LISTING_HOLD_RELEASE_INTERVAL_MS` | `60000` | v2.3: chu kỳ `HoldReleaseJob` (§2.3); `0` tắt (test gọi `runOnce`); `0..3600000` |
| `LISTING_HOLD_RELEASE_GRACE_SECONDS` | `300` | v2.3: khoảng đệm sau `held_until` trước khi nhả tin `HELD` mồ côi (§2.3); `60..86400` |

## 6. DDL (đề xuất theo Báo cáo Bảng 3.5)

```sql
CREATE TABLE listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,                              -- tham chiếu identity, không FK
  listing_type varchar(10) NOT NULL DEFAULT 'RENT' CHECK (listing_type IN ('RENT','SALE')),  -- v2.0
  title varchar(200) NOT NULL,
  description text,
  property_type varchar(20) NOT NULL CHECK (property_type IN ('ROOM','APARTMENT','HOUSE')),
  price_vnd bigint NOT NULL CHECK (price_vnd > 0),
  deposit_amount_vnd bigint,                           -- v2.0: NULL khi SALE (CK_listings_deposit_by_type); v2.2: RENT = round(price_vnd / 10000) * 1000, service tính
  area_m2 numeric(8,2) NOT NULL,
  bedrooms smallint CHECK (bedrooms BETWEEN 0 AND 50),    -- v2.1, NULL = chưa khai
  bathrooms smallint CHECK (bathrooms BETWEEN 0 AND 50),  -- v2.1, NULL = chưa khai
  address varchar(300),
  city_id uuid NOT NULL REFERENCES cities(id),         -- v1.5, thay city varchar(100) (RE.LOCATION §6)
  district_id uuid NOT NULL REFERENCES districts(id),  -- v1.5, thay district varchar(100)
  location geography(Point, 4326) NOT NULL,
  amenities text[] NOT NULL DEFAULT '{}',
  status varchar(20) NOT NULL DEFAULT 'AVAILABLE'
    CHECK (status IN ('AVAILABLE','HELD','DEPOSITED','RENTED','HIDDEN')),
  approval_status varchar(20) NOT NULL DEFAULT 'PENDING_REVIEW'
    CHECK (approval_status IN ('PENDING_REVIEW','APPROVED','REJECTED')),
  reject_reason varchar(500),
  reviewed_by uuid, reviewed_at timestamptz,
  held_until timestamptz,
  held_by_deposit_id uuid,                             -- A8, không có trong Bảng 3.5
  version int NOT NULL DEFAULT 0,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- v2.0: RENT có cọc > 0, SALE không có cọc
  CONSTRAINT "CK_listings_deposit_by_type" CHECK (
    (listing_type = 'RENT' AND deposit_amount_vnd IS NOT NULL AND deposit_amount_vnd > 0)
    OR (listing_type = 'SALE' AND deposit_amount_vnd IS NULL)),
  -- v2.2: giá thuê tối thiểu của tin RENT (BR-04, C33)
  CONSTRAINT "CK_listings_rent_min_price" CHECK (listing_type <> 'RENT' OR price_vnd >= 500000)
);
CREATE INDEX ix_listings_location ON listings USING GIST (location);
CREATE INDEX ix_listings_search ON listings (approval_status, status, district_id) WHERE deleted_at IS NULL;  -- v1.5: district → district_id
CREATE INDEX ix_listings_city ON listings (approval_status, status, city_id) WHERE deleted_at IS NULL;        -- v1.5: lọc cityId
CREATE INDEX ix_listings_price ON listings (price_vnd);
CREATE INDEX ix_listings_owner ON listings (owner_id, created_at DESC);
-- v1.4 (T2.3): index cho cột lọc, sắp xếp của route 11 (non-functional-standards.md §1, MUST)
CREATE INDEX ix_listings_amenities ON listings USING GIN (amenities);                       -- amenities @> $1
CREATE INDEX ix_listings_created ON listings (created_at DESC, id DESC) WHERE deleted_at IS NULL;  -- sort newest
CREATE INDEX ix_listings_area ON listings (area_m2);                                        -- minArea, maxArea
-- v2.1: minBedrooms, minBathrooms của route 11
CREATE INDEX ix_listings_bedrooms ON listings (bedrooms) WHERE deleted_at IS NULL;
CREATE INDEX ix_listings_bathrooms ON listings (bathrooms) WHERE deleted_at IS NULL;
-- v2.0: lọc listingType của route 11
CREATE INDEX ix_listings_type ON listings (listing_type, approval_status, status) WHERE deleted_at IS NULL;
-- v2.3: HoldReleaseJob quét tin HELD quá hạn (§2.3)
CREATE INDEX ix_listings_held_until ON listings (held_until) WHERE status = 'HELD' AND deleted_at IS NULL;

CREATE TABLE listing_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL REFERENCES listings(id),
  object_key varchar(300) NOT NULL UNIQUE,
  sort_order smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_listing_images_listing ON listing_images (listing_id, sort_order);  -- v1.2: đọc ảnh theo tin (NFR §1)
```

### 6.1 Migration v1.5 (`1733300000000-listings-location-ids.ts`, chạy sau `1733200000000-create-locations.ts` của `RE.LOCATION`)

1. `ADD COLUMN city_id uuid REFERENCES cities(id), ADD COLUMN district_id uuid REFERENCES districts(id)` (tạm cho phép `NULL`).
2. Ánh xạ theo tên: `UPDATE listings l SET city_id = c.id, district_id = d.id FROM cities c JOIN districts d ON d.city_id = c.id WHERE l.city = c.name AND l.district = d.name`.
3. **Xóa cứng** tin không ánh xạ được (`city_id IS NULL OR district_id IS NULL`, kể cả tin đã xóa mềm): xóa `listing_images` của các tin đó trước (FK), rồi xóa `listings`; `RAISE NOTICE` số tin, số ảnh đã xóa (chốt 2026-11-26). Object trên S3 của ảnh bị xóa nằm lại (như `tech-debt.md` #14). Rental có thể còn đơn trỏ tới tin bị xóa: API nội bộ trả `404 LISTING_NOT_FOUND` cho các đơn đó (chỉ dữ liệu dev).
4. `ALTER COLUMN city_id SET NOT NULL, ALTER COLUMN district_id SET NOT NULL`.
5. `DROP INDEX ix_listings_search`, `DROP COLUMN district, city`, tạo lại `ix_listings_search` trên `district_id` và tạo `ix_listings_city`.

`down`: thêm lại `district`, `city` dạng `varchar(100)`, điền tên qua JOIN (tin đã xóa ở bước 3 không khôi phục), khôi phục `ix_listings_search` cũ, xóa `ix_listings_city`, `city_id`, `district_id`.

### 6.2 Migration v2.0 (`1733400000000-listings-listing-type.ts`)

1. `ADD COLUMN listing_type varchar(10) NOT NULL DEFAULT 'RENT'` + `CK_listings_listing_type CHECK (listing_type IN ('RENT','SALE'))`: mọi tin đã có thành `RENT`, không đổi dữ liệu khác.
2. `ALTER COLUMN deposit_amount_vnd DROP NOT NULL`; `DROP CONSTRAINT CK_listings_deposit_amount_vnd`; thêm `CK_listings_deposit_by_type` (§6).
3. `CREATE INDEX ix_listings_type`.

`down`: **xóa cứng** tin `SALE` cùng ảnh (như §6.1 bước 3, chỉ dữ liệu dev; `RAISE NOTICE` số tin, số ảnh), bỏ index và `CK_listings_deposit_by_type`, khôi phục `NOT NULL` và `CK_listings_deposit_amount_vnd`, bỏ cột `listing_type`.

### 6.3 Migration v2.1 (`1733500000000-listings-rooms.ts`)

1. `ADD COLUMN bedrooms smallint`, `ADD COLUMN bathrooms smallint` (cho phép `NULL`, không mặc định: tin đã có là "chưa khai") + `CK_listings_bedrooms`, `CK_listings_bathrooms` (`BETWEEN 0 AND 50`).
2. `CREATE INDEX ix_listings_bedrooms`, `ix_listings_bathrooms` (`WHERE deleted_at IS NULL`).

`down`: bỏ hai index, hai cột (mất số đã khai). Seed không đổi: 30 tin seed có số phòng `NULL`.

### 6.4 Migration v2.2 (`1733600000000-listings-deposit-ten-percent.ts`)

1. Đếm tin `RENT` có `price_vnd < 500000` (**kể cả** tin đã xóa mềm, vì CHECK ở bước 3 áp cho mọi dòng). Có → `throw` kèm số tin và tối đa 10 `id`; transaction của migration hoàn tác, dữ liệu không đổi. A sửa giá rồi chạy lại; migration **không** tự sửa giá (C33).
2. `UPDATE listings SET deposit_amount_vnd = ROUND(price_vnd / 10000.0) * 1000 WHERE listing_type = 'RENT'` (kể cả tin đã xóa mềm). `ROUND(numeric)` của Postgres làm tròn `.5` ra xa số 0, với số dương trùng `Math.round` của service. Không đổi `updated_at`, `version`: sửa dữ liệu theo luật mới, không phải chủ trọ sửa tin. Log số dòng đã cập nhật.
3. `ADD CONSTRAINT CK_listings_rent_min_price` (§6).

Đơn đặt cọc đã tạo ở rental giữ bản chụp cũ, không đổi.

`down`: `DROP CONSTRAINT CK_listings_rent_min_price`. Tiền cọc cũ **không khôi phục** (không lưu lại), chỉ dữ liệu dev.

Seed v2.2: `seed-listings.data.ts` bỏ `depositAmountVnd` của 30 tin; seed ghi số tính bằng **cùng hàm** với route 1. DB đã seed (`ON CONFLICT DO NOTHING` không ghi lại) được §6.4 bước 2 tính lại.

Seed `seed:listings` (T2.4) giữ tên trong `seed-listings.data.ts` và ghi `city_id`, `district_id` bằng truy vấn con theo tên (id danh mục khác nhau giữa các môi trường, `RE.LOCATION §1.1`); tên không có trong danh mục → seed báo lỗi, hoàn tác.

### 6.5 Migration v2.3 (`1733700000000-listings-held-until-index.ts`)

`CREATE INDEX ix_listings_held_until ON listings (held_until) WHERE status = 'HELD' AND deleted_at IS NULL` (§6). Không đổi dữ liệu. `down`: `DROP INDEX ix_listings_held_until`.

## 7. Đã chốt

### 2026-11-16

1. Trường và ràng buộc §1.1; `propertyType` 3 giá trị; danh mục tiện ích cố định 11 mã.
2. `approvalStatus`: `PENDING_REVIEW`, `APPROVED`, `REJECTED`.
3. Sửa nội dung hiển thị hoặc thêm ảnh → duyệt lại; sửa giá, cọc, diện tích, tiện ích → không.
4. Ảnh: jpeg/png/webp, ≤ 5 MB, ≤ 10 ảnh/tin. Tìm kiếm: `pageSize` 20, tối đa 50.

### 2026-11-19 (A duyệt kế hoạch T2.2)

5. Phạm vi T2.2 gồm cả route 6 và 12 (đọc); route 11 và API nội bộ ở T2.3.
6. Duyệt lại khi sửa: bảng ở §1.1; tin `REJECTED` sửa bất kỳ trường hoặc thêm ảnh → `PENDING_REVIEW`.
7. Route 8: key đã có → `200` kèm ảnh đã có; ảnh không hợp lệ → `deleteObject`, lỗi xóa chỉ log.
8. Request/response ở §1.4; route 12 vẫn trả tin `HIDDEN`; route 5 trả `204`.

### 2026-11-20 (A chốt §8)

9. Route 1 bắt buộc `address`, `district`, `city` (tìm kiếm lọc theo quận, FR03); `description` tùy chọn, ≤ 5000 ký tự. Chỉ kiểm ở API; DDL §6 giữ cột cho phép `NULL` (không đổi bảng).
10. Ảnh đã lấy upload-url mà không gọi route 8 nằm lại trên S3, không dọn ở bản này (`tech-debt.md` #14; A chốt 2026-11-19).

### 2026-11-20 (A duyệt kế hoạch T2.3)

11. Route 11 trả `ListingSummaryDto` (§1.4): ảnh bìa qua `LEFT JOIN LATERAL`, `distanceM` khi có `lat/lng`; không `images[]`, `description`.
12. Ngữ nghĩa query ở §1.3: `lat`+`lng` đi cùng nhau; `radiusKm` ∈ (0, 50] chỉ khi có `lat/lng`; có `lat/lng` không `radiusKm` → không lọc bán kính, vẫn có `distanceM` và `sort=distance`; `district` so khớp đúng chuỗi; `amenities` CSV; mặc định loại `HIDDEN`, vẫn trả `HELD`, `DEPOSITED`, `RENTED`.
13. Thêm ba index (§6): GIN `amenities`, `(created_at DESC, id DESC) WHERE deleted_at IS NULL`, `area_m2` (bắt buộc theo `non-functional-standards.md §1`, không ghi nợ kỹ thuật).
14. Đổi trạng thái idempotent (§2.2): đích `AVAILABLE` mà tin đã `AVAILABLE` → `200` với mọi `depositId`; tin thuộc đơn khác → `409 LISTING_INVALID_STATUS` kèm `details`. `heldUntil` không kiểm "tương lai".
15. Test 4 chạy trên **fixture** (tin tọa độ thật ở Hà Nội và ~5.000 tin ngẫu nhiên đã `ANALYZE`), vì seed là T2.4 (phụ thuộc T2.3). T2.4 chạy lại `EXPLAIN` bán kính 2 km trên seed thật (`PHASE-2.md`).

`[cần xác nhận]` thuộc **rental**, không chặn listing: cách rental xử lý `409 LISTING_INVALID_STATUS` khi đích `AVAILABLE` — xem `RE.DEPOSIT_SAGA/API_Spec.md §8` và `implementation/van-de-can-quyet-dinh.md` C20.

### 2026-11-29 (người dùng chốt; A duyệt C31 2026-11-30)

16. Thêm `listingType` `RENT`/`SALE`; mặc định `RENT` để client cũ không hỏng.
17. Tin `SALE`: `depositAmountVnd` `null` (cột cho phép `NULL`, CHECK theo loại), không giữ chỗ được (`409 LISTING_NOT_AVAILABLE`), không thêm mã lỗi.
18. `listingType` không sửa được sau khi tạo.

### 2026-11-29 (người dùng chốt; A duyệt C32 2026-11-30)

19. Thêm `bedrooms`, `bathrooms` tùy chọn (`null` = chưa khai), tin cũ để `NULL`.
20. Bộ lọc tối thiểu `minBedrooms`, `minBathrooms` ở route 11; tin chưa khai bị loại khi có bộ lọc.
21. Sửa số phòng của tin `APPROVED` không duyệt lại (cùng nhóm với `areaM2`). Khoảng `0..50` (đề xuất của Claude, người dùng duyệt kế hoạch).

### 2026-11-30 (A chốt C33, thiết kế v2.2)

22. Tin `RENT`: tiền cọc = `round(priceVnd / 10 000) × 1 000`, service tính khi tạo tin và khi route 2 đổi `priceVnd`; chủ trọ không nhập. Thay BR-04 cũ — lệch Báo cáo v2, báo cáo cuối kỳ (T7.1) ghi lại.
23. Giá thuê tin `RENT` ≥ 500.000 đ: `400 VALIDATION_FAILED` trường `priceVnd` ở API, CHECK `CK_listings_rent_min_price` ở DB. Tin `SALE` không đổi (cọc `null`, giá > 0).
24. Gửi `depositAmountVnd` ở route 1, 2 → `400` (trường lạ), không có giai đoạn chuyển tiếp; giao diện bỏ ô tiền cọc cùng đợt.
25. Migration §6.4 tính lại mọi tin `RENT`; gặp tin `RENT` < 500.000 đ thì dừng, không tự sửa giá. Đơn cọc đã tạo giữ bản chụp.
26. Không đổi API nội bộ, sự kiện, mã lỗi; rental, payment không sửa.
27. DB chỉ CHECK giá tối thiểu, **không** CHECK "cọc = 10% giá": luật tính nằm ở service (một hàm dùng chung cho route 1, 2 và seed); fixture test chèn SQL không bị ràng buộc (A chốt sau review thiết kế 2026-11-30).
28. Kiểm chứng payOS thật sau v2.2 tốn tối thiểu 50.000 đ mỗi lần (trước 2.000 đ); chấp nhận, tiền vào tài khoản payOS của nhóm. Demo và thí nghiệm dùng webhook giả như cũ; ghi vào walkthrough listing ở T1.7.

### 2026-11-30 (A chốt C28, thiết kế v2.3)

29. Tin `HELD` mồ côi: phương án (c) — listing có `HoldReleaseJob` (§2.3) đưa về `AVAILABLE`. Không làm (a) (bản chụp thêm `heldUntil`) và (b) (bản chụp trả trạng thái hiệu lực): `listing-internal.v1.yaml` không đổi.
30. Khoảng đệm 5 phút (`LISTING_HOLD_RELEASE_GRACE_SECONDS=300`, tối thiểu 60), chu kỳ 1 phút (`LISTING_HOLD_RELEASE_INTERVAL_MS=60000`).
31. Không sửa rental, payment: sau khi job nhả, rental nhận `200`/`409` theo §2.2 và C20.
32. Thêm `@nestjs/schedule` 6.1.3 vào listing (cùng bản rental, `architecture.md §5`); partial index `ix_listings_held_until` (§6.5).
33. Không đổi BR: đây là hiện thực đúng Báo cáo §4.7.2.

### 2026-12-02 (A chốt C48, thiết kế v2.4)

34. Thêm route 13 `GET /api/v1/admin/listings` cho quản trị viên (phương án (a)); không thêm lọc `approvalStatus` vào route 6.
35. Lọc tùy chọn `approvalStatus`; không lọc thì trả cả ba trạng thái duyệt; gồm mọi `status`, không gồm tin đã xóa.
36. Lọc `PENDING_REVIEW` sắp tin cũ nhất trước (`created_at ASC, id ASC`); còn lại mới nhất trước như route 6.
37. Response `ListingDto` như route 6; không mã lỗi mới, không index mới, không sửa gateway, hợp đồng nội bộ, sự kiện.

## 8. Điểm [cần xác nhận]

v1.5 (người dùng trả lời 2026-11-26, A duyệt 2026-11-30 ở `implementation/van-de-can-quyet-dinh.md` C25):

1. ~~Đổi hợp đồng công khai (MAJOR): body route 1, 2 và query route 11 dùng `cityId`, `districtId` thay chuỗi `city`, `district`; `listings` bỏ hai cột chuỗi. Đổi hành vi đã merge ở T2.2, T2.3 nên cần A chốt (CLAUDE.md §8 NEVER).~~ A duyệt 2026-11-30 (C25). Giao diện (repo `real-estate`) sửa form tạo/sửa tin và bộ lọc tìm kiếm cùng đợt.
2. ~~Tin có tên không khớp danh mục khi migration~~ — người dùng chốt 2026-11-26: xóa cứng (§6.1 bước 3); `city_id`, `district_id` `NOT NULL`. Thay quyết định 9 cho hai cột này.

v2.0 (`listingType`, C31):

3. ~~A duyệt thêm loại tin `SALE` — mở rộng phạm vi Báo cáo v2 (hệ thống cho thuê, FR đặt cọc).~~ A duyệt 2026-11-30 (C31). Báo cáo cuối kỳ (T7.1) ghi lại.
4. Trạng thái "đã bán" cho tin `SALE` (hiện chỉ `AVAILABLE`/`HIDDEN`; chủ tin ẩn hoặc xóa khi đã bán). Chưa làm.
5. Liên hệ người bán qua `RE.CHAT` (hội thoại theo tin `SALE`): thiết kế khi làm chat.

v2.1 (`bedrooms`, `bathrooms`, C32):

6. ~~Seed dev có nên khai số phòng cho 30 tin mẫu không~~ A chốt 2026-11-30 (C32): không khai, 30 tin seed giữ `NULL`.

v2.2 (tiền cọc tự tính, C33): không còn điểm mở.

v2.3 (job nhả giữ chỗ mồ côi, C28): không còn điểm mở.

v2.4 (danh sách tin cho quản trị viên, C48): không còn điểm mở.
