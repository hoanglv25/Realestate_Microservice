# RE.LISTING — Nhật ký thay đổi thiết kế

> Tạo ở lần sửa đầu tiên sau baseline v1.0 (`standards/design-standards.md §9`). Mục mới lên đầu, không sửa mục cũ.

## [v2.5] — 2026-12-04

- **type:** MINOR
- **author:** Claude (B yêu cầu và duyệt kế hoạch 2026-12-04; [cần xác nhận] A — task ngoài kế hoạch)
- **summary:** API nội bộ đổi trạng thái nhận thêm cặp `RENTED → AVAILABLE` (trả phòng).

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md §2.2` (bảng chuyển) | Thêm |

- **Cũ:** tin `RENTED` không có đường về `AVAILABLE`; gọi đích `AVAILABLE` → `409 LISTING_INVALID_STATUS`.
- **Mới:** `RENTED → AVAILABLE` khi `held_by_deposit_id = depositId` (đúng đơn đang thuê), xóa `held_until`,
  `held_by_deposit_id` như các đích `AVAILABLE` khác. Quy tắc idempotent §2.2 giữ nguyên.
- **Lý do:** luồng trả phòng ở rental (`RE.DEPOSIT_LIFECYCLE` v1.4): người thuê rời đi thì phòng cho thuê lại được.

### File design đã sửa

- `API_Spec.md §2.2`; header 3 file v2.4 → v2.5

### Ảnh hưởng

- `listing-hold.rules.ts` (bảng `STATUS_TRANSITIONS`), test; `contracts/openapi/listing-internal.v1.yaml` (mô tả cặp mới).
  Không đổi route, body, mã lỗi, DDL. Bên gọi duy nhất là rental.

## [v2.4] — 2026-12-02

- **type:** MINOR
- **author:** Claude, theo quyết định của A (`implementation/van-de-can-quyet-dinh.md` C48, chốt 2026-12-02)
- **summary:** Thêm route 13 `GET /api/v1/admin/listings` để quản trị viên xem danh sách tin kèm trạng thái duyệt, lọc `approvalStatus`, phân trang.

### Thay đổi

**1.** Route 13 cho quản trị viên.

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md §1` (bảng route), `§1.4` (`ListingDto`, bảng request/response), `§1.5` (mới) | Thêm |

- **Cũ:** quản trị viên chỉ duyệt/từ chối theo `id` (route 9, 10); không có route trả tin chờ duyệt, giao diện không dựng được hàng chờ duyệt.
- **Mới:** `GET /api/v1/admin/listings?approvalStatus=&page=&pageSize=` trả `ListingDto` của mọi tin chưa xóa; `PENDING_REVIEW` sắp cũ nhất trước, còn lại mới nhất trước.
- **Lý do:** C48 (rà soát trước demo 2026-12-02), UC-LST-02.

**2.** Thành phần, test 55–58, số truy vấn.

| # | Vị trí | Loại |
|---|---|---|
| 2 | `Component_Class_Design.md §1` (bảng v2.4), `§3` (test 55–58); `Processing_Flow.md §5` | Thêm |

**3.** Chốt quyết định 34–37.

| # | Vị trí | Loại |
|---|---|---|
| 3 | `API_Spec.md §7, §8` | Chốt |

### File design đã sửa

- `API_Spec.md` (§1, §1.4, §1.5, §7, §8), `Component_Class_Design.md` (§1, §3, §4), `Processing_Flow.md` (§5); header 3 file v2.3 → v2.4

### Ảnh hưởng

- Thêm một route công khai mức `admin`; không đổi route cũ, API nội bộ (`listing-internal.v1.yaml`), sự kiện, mã lỗi, DDL. Gateway, rental, payment không sửa.
- Giao diện (repo `real-estate`) thêm trang hàng chờ duyệt cho quản trị viên.

## [v2.3] — 2026-11-30

- **type:** MINOR
- **author:** Claude, theo quyết định của A (`implementation/van-de-can-quyet-dinh.md` C28, chốt 2026-11-30)
- **summary:** Listing có `HoldReleaseJob` đưa tin `HELD` mồ côi (không đơn nào trỏ tới) về `AVAILABLE` sau `held_until` + khoảng đệm 5 phút.

### Thay đổi

**1.** Job nhả giữ chỗ mồ côi.

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md §2.1, §2.3`; `Processing_Flow.md §1, §7` | Thêm |

- **Cũ:** A9 (`held_until < now()` trong câu giữ chỗ) là cơ chế duy nhất; saga của rental chặn bản chụp `HELD` nên A9 không chạy, tin mồ côi kẹt `HELD` vĩnh viễn.
- **Mới:** mỗi phút một câu `UPDATE` nhả tin `HELD` quá `held_until` hơn 5 phút; tin có đơn thật đã được rental nhả trước đó.
- **Lý do:** C28 (review 2026-11-28); Báo cáo §4.7.2. Chọn (c) thay vì (a)/(b): giao diện thấy `HELD` vẫn ẩn nút đặt cọc, và không đổi hợp đồng nội bộ.

**2.** Hai biến môi trường, partial index `ix_listings_held_until`, migration `1733700000000`.

| # | Vị trí | Loại |
|---|---|---|
| 2 | `API_Spec.md §5, §6, §6.5` | Thêm |

**3.** Chốt quyết định 29–33.

| # | Vị trí | Loại |
|---|---|---|
| 3 | `API_Spec.md §7, §8` | Chốt |

### File design đã sửa

- `API_Spec.md` (§2.1, §2.3, §5, §6, §6.5, §7, §8), `Component_Class_Design.md` (§1 bảng v2.3, test 48–54), `Processing_Flow.md` (§1, §5, §7); header 3 file v2.2 → v2.3
- Ngoài thư mục: `architecture.md §3` (bảng service), `project-structure.md` (`jobs/`)

### Ảnh hưởng

- Không đổi API công khai, API nội bộ (`listing-internal.v1.yaml`), sự kiện, mã lỗi. Rental, payment không sửa.
- Listing thêm phụ thuộc `@nestjs/schedule` 6.1.3 và một tiến trình nền (1 truy vấn mỗi phút).
- Webhook `PAID` trễ hơn khoảng đệm sau `held_until` (tiền vào trước hạn): rental đẩy `DEPOSITED` nhận `409` (C20) — hạn chế đã biết, xử lý tay bằng hoàn tiền.

## [v2.2] — 2026-11-30

- **type:** MAJOR
- **author:** Claude, theo quyết định của A (`implementation/van-de-can-quyet-dinh.md` C33, chốt 2026-11-29, bổ sung 2026-11-30)
- **summary:** Tiền cọc tin cho thuê do listing tự tính bằng 10% giá thuê (làm tròn tới 1.000 đ), không còn nhận từ chủ trọ; giá thuê tối thiểu 500.000 đ.

### Thay đổi

**1.** `depositAmountVnd` bỏ khỏi body route 1, 2 (chỉ đọc).

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md §1.1, §1.4` | Đổi (MAJOR: route 1 tin `RENT` đang bắt buộc trường này, nay gửi → `400`) |

- **Cũ:** `RENT` bắt buộc gửi `depositAmountVnd > 0`; route 2 sửa được cọc.
- **Mới:** gửi `depositAmountVnd` (mọi loại tin, kể cả `null`) → `400 VALIDATION_FAILED` trường lạ; `RENT`: cọc = `round(priceVnd / 10 000) × 1 000`, tính khi tạo và khi route 2 đổi `priceVnd`; `SALE` giữ `null`.
- **Lý do:** A chốt C33: tiền cọc thống nhất 10% giá thuê thay BR-04 "chủ trọ đặt"; không giai đoạn chuyển tiếp, giao diện sửa cùng đợt.

**2.** Giá thuê tối thiểu tin `RENT`.

| # | Vị trí | Loại |
|---|---|---|
| 2 | `API_Spec.md §1.1, §1.2` (mục 2b), `§6` | Thêm |

- **Cũ:** `priceVnd > 0` với mọi loại tin.
- **Mới:** tin `RENT` `priceVnd ≥ 500 000`, nhỏ hơn → `400 VALIDATION_FAILED` trường `priceVnd` (route 1 ở DTO; route 2 trên dòng đã đọc, sau `404`/`403`); CHECK `CK_listings_rent_min_price`. Không thêm mã lỗi.
- **Lý do:** cọc tối thiểu 50.000 đ (C33).

**3.** Bảng duyệt lại khi sửa: bỏ `depositAmountVnd` khỏi nhóm "giữ `APPROVED`"; `priceVnd` vẫn giữ `APPROVED`, cọc tính lại theo.

| # | Vị trí | Loại |
|---|---|---|
| 3 | `API_Spec.md §1.1` | Sửa |

**4.** Migration `1733600000000-listings-deposit-ten-percent.ts`: dừng nếu có tin `RENT` < 500.000 đ, tính lại cọc mọi tin `RENT`, thêm CHECK. Seed bỏ `depositAmountVnd`, ghi số tự tính.

| # | Vị trí | Loại |
|---|---|---|
| 4 | `API_Spec.md §6, §6.4` | Thêm |

**5.** Chốt C31, C32 (A duyệt 2026-11-30): đóng `§8` mục 3, 6; seed không khai số phòng.

| # | Vị trí | Loại |
|---|---|---|
| 5 | `API_Spec.md §7, §8` | Chốt |

### File design đã sửa

- `API_Spec.md` (§1.1, §1.2, §1.4, §6, §6.4, §7 mục 22–26, §8), `Component_Class_Design.md` (§1 bảng v2.2, test 40–47), `Processing_Flow.md` (§5); header 3 file v2.1 → v2.2
- Ngoài thư mục: `business-spec/RE.BUSINESS_RULES.md` BR-04, `RE.SRS.md` FR02, `data-model.md`

### Ảnh hưởng

- API công khai route 1, 2 đổi (MAJOR). Không đổi API nội bộ (bản chụp vẫn có `depositAmountVnd`), sự kiện, mã lỗi; rental, payment không sửa. Số truy vấn không đổi.
- Đơn đặt cọc đã tạo giữ bản chụp cũ; đơn mới dùng cọc theo giá hiện tại của tin.
- Giao diện (repo `real-estate`): form tạo/sửa tin bỏ ô tiền cọc, hiện cọc tạm tính 10% khi nhập giá; báo lỗi giá thuê < 500.000 đ. Giao diện cũ còn gửi `depositAmountVnd` sẽ nhận `400`.

## [v2.1] — 2026-11-29

- **type:** MINOR
- **author:** Claude (theo yêu cầu người dùng 2026-11-29), chờ A duyệt (`implementation/van-de-can-quyet-dinh.md` C32)
- **summary:** Tin đăng có số phòng ngủ `bedrooms`, số phòng tắm `bathrooms` (tùy chọn); tìm kiếm lọc tối thiểu `minBedrooms`, `minBathrooms`.

### Thay đổi

**1.** Hai trường tùy chọn ở route 1, 2, `ListingDto`, `ListingSummaryDto`.

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md §1.1, §1.4` | Thêm |

- **Cũ:** không có số phòng.
- **Mới:** `bedrooms`, `bathrooms` `int 0..50 | null`; không gửi → `null`; sửa không duyệt lại.
- **Lý do:** người xem cần biết số phòng ngủ, phòng tắm; tùy chọn để client cũ và tin cũ không hỏng (người dùng chốt 2026-11-29).

**2.** Bộ lọc `minBedrooms`, `minBathrooms` (route 11).

| # | Vị trí | Loại |
|---|---|---|
| 2 | `API_Spec.md §1.3` | Thêm |

**3.** Migration `1733500000000-listings-rooms.ts`, CHECK `0..50`, index `ix_listings_bedrooms`, `ix_listings_bathrooms` (`non-functional-standards.md §1`).

| # | Vị trí | Loại |
|---|---|---|
| 3 | `API_Spec.md §6, §6.3` | Thêm |

### File design đã sửa

- `API_Spec.md`, `Component_Class_Design.md` (§1 bảng v2.1, test 35–39); header 3 file v2.0 → v2.1

### Ảnh hưởng

- Không đổi API nội bộ (bản chụp không có số phòng), không đổi mã lỗi; số truy vấn không đổi.
- Giao diện: hai ô nhập số ở form tạo/sửa tin; hiện "x phòng ngủ · y phòng tắm" ở chi tiết và thẻ kết quả (ẩn khi `null`); bộ lọc tối thiểu.

## [v2.0] — 2026-11-29

- **type:** MAJOR
- **author:** Claude (theo yêu cầu người dùng 2026-11-29), chờ A duyệt (`implementation/van-de-can-quyet-dinh.md` C31)
- **summary:** Tin đăng có loại `listingType` `RENT` (cho thuê) hoặc `SALE` (cần bán); tin `SALE` không có tiền cọc và không giữ chỗ được.

### Thay đổi

**1.** Trường mới `listingType` ở route 1 (tùy chọn, mặc định `RENT`), `ListingDto`, `ListingSummaryDto`, bản chụp nội bộ (route a); bộ lọc `listingType` ở route 11.

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md §1.1, §1.3, §1.4, §2` | Thêm |

- **Cũ:** không có loại tin; mọi tin là cho thuê.
- **Mới:** `RENT` | `SALE`; không sửa được ở route 2.
- **Lý do:** người dùng cần đăng tin cần bán để sau này người mua liên hệ qua chat; hệ thống vẫn chỉ nhận cọc cho thuê.

**2.** `depositAmountVnd` thành nullable (đổi shape response — MAJOR).

| # | Vị trí | Loại |
|---|---|---|
| 2 | `API_Spec.md §1.1, §1.4, §6`, `contracts/openapi/listing-internal.v1.yaml` `ListingSnapshot` | Sửa |

- **Cũ:** `int > 0`, bắt buộc, cột `NOT NULL`.
- **Mới:** `RENT` như cũ; `SALE` không gửi, lưu và trả `null`; CHECK `CK_listings_deposit_by_type`.
- **Lý do:** người dùng chốt 2026-11-29 (không dùng giá trị giả `0`).

**3.** Giữ chỗ (route b) thêm điều kiện `listing_type = 'RENT'`; tin `SALE` → `409 LISTING_NOT_AVAILABLE` (không thêm mã lỗi).

| # | Vị trí | Loại |
|---|---|---|
| 3 | `API_Spec.md §2.1`, `Processing_Flow.md §1, §3` | Sửa |

**4.** Migration `1733400000000-listings-listing-type.ts`, index `ix_listings_type` (`non-functional-standards.md §1`).

| # | Vị trí | Loại |
|---|---|---|
| 4 | `API_Spec.md §6, §6.2` | Thêm |

### File design đã sửa

- `API_Spec.md`, `Component_Class_Design.md` (§1 bảng v2.0, test 27–34), `Processing_Flow.md`; header 3 file v1.7 → v2.0
- `RENTAL/RE.DEPOSIT_SAGA` v1.5 (rental chặn sớm tin `SALE` sau bản chụp)

### Ảnh hưởng

- Giao diện (repo `real-estate`): form tạo tin chọn loại, ẩn ô tiền cọc khi `SALE`; trang chi tiết ẩn nút đặt cọc khi `listingType = SALE`; xử lý `depositAmountVnd: null`; bộ lọc loại tin.
- Rental (bên gọi route a): đọc `listingType`, `depositAmountVnd` nullable; sửa cùng PR.
- Tin đã có thành `RENT`, không đổi hành vi.

## [v1.7] — 2026-11-28

- **type:** PATCH
- **author:** Claude (T1.6, A duyệt kế hoạch 2026-11-28)
- **summary:** API nội bộ cần header `X-Internal-Token`, chỉ rental được gọi (ADR-0017, C30). Không đổi route, body, mã lỗi nghiệp vụ.

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §2 (ghi chú xác thực), bảng biến môi trường | Thêm |

- **Cũ:** route nội bộ `@Public()`, tin mạng Docker.
- **Mới:** `@InternalApi('rental')`; lỗi xác thực `401 INTERNAL_AUTH_INVALID`, `403 INTERNAL_CALLER_FORBIDDEN`, `503 INTERNAL_AUTH_NOT_CONFIGURED` (mã kỹ thuật của template, `RE.SERVICE_TEMPLATE` v2.3). Biến bắt buộc: `INTERNAL_CALLER_TOKENS`.
- **Lý do:** review 2026-11-28 (C1): service con lỡ có URL công khai là lộ API nội bộ. PATCH vì bên gọi đúng cấu hình không thấy khác biệt.

### File design đã sửa

- `API_Spec.md` §2, bảng biến
- Header 3 file: v1.6 → v1.7

### Ảnh hưởng

- Controller nội bộ, `config/*.env.ts`, `contracts/openapi/`, test hạ tầng của API nội bộ.

## [v1.6] — 2026-11-26

- **type:** MINOR
- **author:** Claude (T1.4, A duyệt kế hoạch 2026-11-26)
- **summary:** Kho ảnh tin đăng là Cloudflare R2 thay Silo (ADR-0016); chỉ đổi nhãn sơ đồ, luồng không đổi.

### Thay đổi

**1.** Đổi nhãn bên tham gia S3 trong sơ đồ tải ảnh.

| # | Vị trí | Loại |
|---|---|---|
| 1 | `Processing_Flow.md` sơ đồ luồng ảnh | Sửa |

- **Cũ:** `participant S3 as S3 (Silo)`.
- **Mới:** `participant S3 as S3 (Cloudflare R2)`.
- **Lý do:** ADR-0016 (A chốt C26 2026-11-26) thay Silo bằng R2 cho dev và production. Bucket `listing-images` tạo sẵn trên R2; service không còn tự tạo bucket (`RE.SERVICE_TEMPLATE` v2.2). Presigned PUT/GET, `HeadObject`, `deleteObject` giữ nguyên.

### File design đã sửa

- `Processing_Flow.md` (nhãn sơ đồ)
- Header 3 file: v1.5 → v1.6 (`API_Spec.md`, `Component_Class_Design.md` chỉ đổi số phiên bản)

### Ảnh hưởng

- Không đổi API, mã lỗi, bảng hay hợp đồng. Test hạ tầng ảnh (test 12, 13, 16, 17) chạy trên R2 khi `.env` gốc có cấu hình S3 (T1.4).

## [v1.5] — 2026-11-26

- **type:** MAJOR
- **author:** Claude (đề xuất theo trả lời của người dùng 2026-11-26), chờ A duyệt (`implementation/van-de-can-quyet-dinh.md` C25)
- **summary:** Tin đăng tham chiếu danh mục địa giới `RE.LOCATION` bằng `cityId`, `districtId`; bỏ cột chuỗi `city`, `district`; tìm kiếm lọc theo id.

### Thay đổi

**1.** Hợp đồng route 1, 2 (body), response `ListingDto`, `ListingSummaryDto`.

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1.1 (bảng trường, bảng duyệt lại), §1.2 (mục 2a), §1.4 | Sửa |

- **Cũ:** body có `city`, `district` dạng chuỗi tự do 1–100 ký tự; response trả lại đúng chuỗi đó.
- **Mới:** body có `cityId`, `districtId` (UUID, bắt buộc khi tạo, đi cùng nhau khi sửa, quận phải thuộc tỉnh → `400 VALIDATION_FAILED` nếu sai); response có `cityId`, `districtId` và tên `city`, `district` đọc qua JOIN.
- **Lý do:** form tạo tin chọn từ danh sách thay vì gõ tự do (yêu cầu người dùng 2026-11-26); chuỗi tự do làm bộ lọc quận (FR03) trượt khi gõ khác chữ.

**2.** Tìm kiếm (route 11).

| # | Vị trí | Loại |
|---|---|---|
| 2 | `API_Spec.md` §1.3 | Sửa |

- **Cũ:** `district` so khớp đúng chuỗi.
- **Mới:** `districtId`, `cityId` (UUID) so khớp `district_id`, `city_id`.
- **Lý do:** cột chuỗi bị bỏ (mục 3).

**3.** DDL, migration, seed.

| # | Vị trí | Loại |
|---|---|---|
| 3 | `API_Spec.md` §6, §6.1 (mới) | Sửa, thêm |

- **Cũ:** `listings.district`, `listings.city` `varchar(100)`; `ix_listings_search` trên `district`.
- **Mới:** `city_id`, `district_id` `NOT NULL`, có FK tới `cities`, `districts`; migration ánh xạ theo tên, **xóa cứng** tin không ánh xạ được (và ảnh của tin), rồi bỏ cột chuỗi; `ix_listings_search` trên `district_id`, thêm `ix_listings_city`; seed ghi id bằng truy vấn con theo tên.
- **Lý do:** người dùng chọn chỉ lưu id (2026-11-26), một nguồn tên duy nhất là danh mục.

**4.** Thành phần, test, số truy vấn.

| # | Vị trí | Loại |
|---|---|---|
| 4 | `Component_Class_Design.md` §1 (bảng file v1.5), §3 (test 18 sửa; 22–26 thêm) | Sửa, thêm |
| 5 | `Processing_Flow.md` §5 (tìm kiếm, thêm, sửa) | Sửa |
| 6 | `API_Spec.md` §8 | Sửa |

### File design đã sửa

- `RE.LISTING/API_Spec.md`, `Component_Class_Design.md`, `Processing_Flow.md`: header v1.4 → v1.5.
- Mới: `design/LISTING/RE.LOCATION/` (v1.0). Sửa: `RE.GATEWAY` v1.4 (định tuyến `cities`, `districts`).

### Ảnh hưởng

- **Phá hợp đồng công khai:** client gửi `city`/`district` nhận `400` (`forbidNonWhitelisted`). Giao diện (repo `real-estate`) sửa form tạo/sửa tin, trang chi tiết (đọc thêm id) và bộ lọc tìm kiếm cùng đợt. `services/listing/openapi.json` xuất lại.
- API nội bộ, sự kiện, `contracts/`: không đổi (bản chụp route a không có địa chỉ).
- Dữ liệu dev: tin có tên không khớp danh mục bị xóa cứng cùng ảnh (`§6.1` bước 3); object S3 của ảnh nằm lại; đơn ở rental trỏ tới tin đó nhận `404` khi gọi API nội bộ.
- Task: `implementation/PHASE-2.md` T2.6.

## [v1.4] — 2026-11-20

- **type:** MINOR
- **author:** hoang.lv (A duyệt kế hoạch T2.3 cùng ngày)
- **summary:** Chốt response và ngữ nghĩa query của tìm kiếm (route 11), ba index cho lọc và sắp xếp, quy tắc idempotent của đổi trạng thái theo đơn, cách chứng minh `EXPLAIN` khi chưa có seed.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1.3 (bảng ngữ nghĩa query, thứ tự, điều kiện nền) | Sửa |
| 2 | `API_Spec.md` §1.4 (`ListingSummaryDto`, route 11) | Thêm |
| 3 | `API_Spec.md` §2 (route a), §2.1 (`heldUntil`), §2.2 (bảng idempotent, `details`) | Sửa |
| 4 | `API_Spec.md` §6 (`ix_listings_amenities`, `ix_listings_created`, `ix_listings_area`) | Thêm |
| 5 | `API_Spec.md` §7 (mục 11–15) | Thêm |
| 6 | `Component_Class_Design.md` §1, §2, §3 (test 4, 10, 11 sửa; test 18–21 thêm), §4 | Sửa |
| 7 | `Processing_Flow.md` §5 (dòng tìm kiếm, bản chụp), §6 (tìm kiếm theo bán kính) | Sửa, thêm |

- **Cũ:** §1.3 chỉ liệt kê tên tham số; response route 11 chưa có hình dạng; DDL §6 không có index cho `created_at` (sắp `newest` mặc định), `amenities` (`@>`) và `area_m2` (lọc diện tích); §2.2 viết "đã ở đích với cùng `depositId` → `200`" nên không áp được cho đích `AVAILABLE` (listing xóa `held_by_deposit_id` khi về `AVAILABLE`); test 4 chạy "trên seed" trong khi seed là T2.4, phụ thuộc T2.3.
- **Mới:**
  - Route 11 trả `ListingSummaryDto` (ảnh bìa, `distanceM` khi có `lat/lng`, không `images[]`, `description`). `lat`+`lng` đi cùng nhau; `radiusKm` ∈ (0, 50] và chỉ khi có `lat/lng`; có `lat/lng` không `radiusKm` → không lọc bán kính, vẫn có `distanceM`; `sort=distance` cần `lat/lng`; `district` so khớp đúng chuỗi; `amenities` CSV; mặc định loại `HIDDEN`, vẫn trả `HELD`, `DEPOSITED`, `RENTED`.
  - Ba index mới bắt buộc (không ghi nợ kỹ thuật).
  - Đổi trạng thái: đích `AVAILABLE` và tin đã `AVAILABLE` → `200` với mọi `depositId`; tin thuộc đơn khác → `409 LISTING_INVALID_STATUS` kèm `details { current, target }`; `heldUntil` không kiểm "tương lai".
  - Test 4 chạy trên fixture (tin tọa độ thật + ~5.000 tin ngẫu nhiên đã `ANALYZE`); T2.4 chạy lại `EXPLAIN` bán kính 2 km trên seed.
- **Lý do:** A chốt khi duyệt kế hoạch T2.3 (2026-11-20). Viết trước code theo `design-standards.md §9`; index theo `non-functional-standards.md §1` ("MUST có index cho cột lọc, sắp xếp"); với ~30 dòng seed, planner có thể chọn quét tuần tự nên cần tập dữ liệu đủ lớn mới chứng minh được GiST.

### File design đã sửa

- `API_Spec.md` §1.3, §1.4, §2, §2.1, §2.2, §6, §7
- `Component_Class_Design.md` §1, §2, §3, §4
- `Processing_Flow.md` §5, §6
- Header 3 file: v1.3 → v1.4

### Ảnh hưởng

- listing (T2.3): thêm `ListingSummaryDto`, bộ dựng SQL tìm kiếm, `ListingHoldService`, controller nội bộ; migration thêm 3 index; `listingInvalidStatus` nhận `details`.
- rental (T3.3, C): cần xử lý `409 LISTING_INVALID_STATUS` khi đích `AVAILABLE` là kết cục cuối, không retry (`[cần xác nhận]` ở `RE.DEPOSIT_SAGA/API_Spec.md §8`, `van-de-can-quyet-dinh.md` C20). Không sửa rental ở T2.3.
- T2.4: thêm vào DoD "chạy lại `EXPLAIN` bán kính 2 km trên seed thật".
- `contracts/`: không đổi (`listing-internal.v1.yaml` đã khớp). Gateway: không đổi.

## [v1.3] — 2026-11-20

- **type:** MINOR
- **author:** hoang.lv (A chốt §8 sau khi T2.2 merge)
- **summary:** Chốt hai điểm `[cần xác nhận]` còn lại: trường bắt buộc khi tạo tin, độ dài mô tả, ảnh không xác nhận trên S3.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1.1 (`description`, `district`/`city`/`address`) | Sửa |
| 2 | `API_Spec.md` §7 (mục 9–10) | Thêm |
| 3 | `API_Spec.md` §8 | Xóa |

- **Cũ:** §8 ghi `description` ≤ 5000 và `address`, `district`, `city` bắt buộc ở route 1 là đề xuất của Claude, chờ xác nhận; ảnh không xác nhận nằm lại trên S3 cũng để ở §8.
- **Mới:** A chốt đúng như đề xuất; ghi vào §1.1 và §7. DDL §6 không đổi (cột vẫn cho phép `NULL`, chỉ kiểm ở API). §8 không còn điểm nào.
- **Lý do:** business-spec (Báo cáo v2) không quy định; tìm kiếm FR03 lọc theo quận nên tin thiếu quận không lọc ra được. Code T2.2 (PR #19) đã làm theo đề xuất, không phải sửa.

### File design đã sửa

- `API_Spec.md` §1.1, §7, §8
- Header 3 file: v1.2 → v1.3

### Ảnh hưởng

- listing: không đổi code (DTO đã kiểm như trên từ T2.2).
- `contracts/`: không đổi. Gateway: không đổi.

## [v1.2] — 2026-11-19

- **type:** MINOR
- **author:** hoang.lv (A duyệt kế hoạch T2.2 cùng ngày)
- **summary:** Chốt response/request, duyệt lại khi sửa tin `REJECTED`, xác nhận ảnh idempotent, dọn object ảnh không hợp lệ, phạm vi đọc của T2.2.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1.1 (bảng duyệt lại) | Sửa |
| 2 | `API_Spec.md` §1.2 (mục 5–8) | Sửa |
| 3 | `API_Spec.md` §1.4, §7, §8 | Thêm |
| 4 | `Component_Class_Design.md` §1, §3 (test 13–17) | Sửa |
| 5 | `Processing_Flow.md` §2, §5 | Sửa |
| 6 | `API_Spec.md` §6 (thêm `ix_listing_images_listing`) | Thêm |

- **Cũ:** chỉ tin `APPROVED` có quy tắc duyệt lại; xác nhận ảnh trùng key chưa nói; ảnh không hợp lệ chỉ trả `400`; chưa có hình dạng response của route 1–10, 12.
- **Mới:** tin `REJECTED` sửa bất kỳ trường hoặc thêm ảnh → `PENDING_REVIEW`; key trùng → `200` kèm ảnh đã có; ảnh không hợp lệ → `deleteObject` (lỗi chỉ log); `ListingDto`, request/response từng route; route 12 vẫn trả tin `HIDDEN`; route 5 trả `204`; `ListingQueryService.findMine/findPublic` làm ở T2.2.
- **Lý do:** A chốt khi duyệt kế hoạch T2.2 (2026-11-19); viết trước code theo `design-standards.md §9`.

### File design đã sửa

- `API_Spec.md` §1.1, §1.2, §1.4 (mới), §7, §8 (mới)
- `Component_Class_Design.md` §1, §3
- `Processing_Flow.md` §2, §5
- Header 3 file: v1.1 → v1.2

### Ảnh hưởng

- listing (T2.2): DTO, `listing-edit.rules.ts`, `ListingImageService` (key trùng, `deleteObject`).
- `StorageService.deleteObject` đã có; `headObject` thêm ở `RE.SERVICE_TEMPLATE` v2.1.
- `contracts/`: không đổi. Gateway: không đổi.

## [v1.1] — 2026-11-16

- **type:** MINOR
- **author:** hoang.lv (A chốt cùng nhóm; người phụ trách code xem lại khi nhận task)
- **summary:** Chốt giá trị cố định, quy tắc duyệt lại khi sửa, giới hạn ảnh và phân trang tìm kiếm.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1.1, §1.2, §1.3, §4, §5, §6, §7 | Sửa |
| 2 | `Component_Class_Design.md` §4 | Sửa |

- **Cũ:** các điểm `[cần xác nhận]` ở những mục trên.
- **Mới:** giá trị đã chốt, tóm ở mục "Đã chốt 2026-11-16" cuối `API_Spec.md`.
- **Lý do:** chốt trước khi code; ghi ở `implementation/van-de-can-quyet-dinh.md` mục D ngày 2026-11-16.

### File design đã sửa

- `API_Spec.md` §1.1, §1.2, §1.3, §4, §5, §6, §7
- `Component_Class_Design.md` §4
- Header 3 file: v1.0 → v1.1

### Ảnh hưởng

- listing (B, T2.2, T2.3): DTO, migration (`property_type` NOT NULL + CHECK), mã lỗi mới `LISTING_IMAGE_LIMIT_REACHED`, biến `LISTING_IMAGE_MAX_COUNT`.
