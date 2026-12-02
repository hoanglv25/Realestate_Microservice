# RE.DEPOSIT_SAGA — Nhật ký thay đổi thiết kế

> Tạo ở lần sửa đầu tiên sau baseline v1.0 (`standards/design-standards.md §9`). Mục mới lên đầu, không sửa mục cũ.

## [v2.0] — 2026-12-02

- **type:** MAJOR
- **author:** Claude (A duyệt kế hoạch 2026-12-02; chốt lại B2 sau PR #53)
- **summary:** DDL `deposits` bỏ cột `seller_acknowledged_at` vì bước chủ trọ xác nhận đơn đã bỏ (`RE.DEPOSIT_LIFECYCLE` v2.0). Không đổi route, sự kiện, mã lỗi của saga.

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §6 DDL `deposits`: cột `seller_acknowledged_at` | Xóa |

- **Cũ:** `seller_acknowledged_at timestamptz` (Báo cáo Bảng 3.5), mốc chủ trọ xác nhận đơn.
- **Mới:** không có cột; migration rental `1766000000000-drop-seller-acknowledged-at` xóa cột (down thêm lại `NULL`).
- **Lý do:** cột chỉ phục vụ route `acknowledge` (đã xóa). Kiểm trên Postgres 16 sau `migration:run`: không index, ràng buộc, view nào phụ thuộc; ngoài bước xác nhận không service, `contracts/`, sự kiện, job, script đo nào dùng. A yêu cầu xóa hẳn (2026-12-02). Header bỏ ghi chú "phần v1.5 chờ A duyệt" vì C31 đã chốt 2026-11-30.

### File design đã sửa

- `API_Spec.md` §6
- Header 3 file: v1.5 → v2.0

### Ảnh hưởng

- rental: `entities/deposit.entity.ts`, migration mới, `deposit-lifecycle.infra-spec.ts` (câu `INSERT` tạo đơn mẫu).
- `data-model.md` (ERD `deposits`). Báo cáo cuối kỳ sửa Bảng 3.5.

## [v1.5] — 2026-11-29

- **type:** MINOR
- **author:** Claude (theo yêu cầu người dùng 2026-11-29), chờ A duyệt (`implementation/van-de-can-quyet-dinh.md` C31)
- **summary:** Bước 3 của saga từ chối tin `SALE` ngay sau bản chụp (`RE.LISTING` v2.0). Không đổi route, mã lỗi.

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1 bước 3 | Sửa |
| 2 | `Component_Class_Design.md` §8 test 19 | Thêm |

- **Cũ:** chỉ kiểm `approvalStatus = APPROVED`, `status = AVAILABLE`.
- **Mới:** thêm `listingType = SALE` → `409 LISTING_NOT_AVAILABLE`; `ListingSnapshot` có `listingType`, `depositAmountVnd: number | null`.
- **Lý do:** tin cần bán không nhận đặt cọc. Listing cũng chặn ở giữ chỗ (`RE.LISTING §2.1`); kiểm ở rental tránh một lời gọi `hold` thừa và bảo đảm `amount_vnd` không bao giờ `null`.

### File design đã sửa

- `API_Spec.md`, `Component_Class_Design.md`; header 3 file v1.4 → v1.5

### Ảnh hưởng

- `clients/listing.client.ts` (kiểu `ListingSnapshot`), `deposit-saga.service.ts` bước 3.

## [v1.4] — 2026-11-25

- **type:** MINOR
- **author:** hoang.lv (A duyệt kế hoạch T3.4b cùng Claude, B1–B7)
- **summary:** Chốt chi tiết `HoldExpiryJob` khi làm T3.4b; tách khung job `IntervalJob`. Không đổi route, mã lỗi, hợp đồng.

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §5 `HOLD_EXPIRY_INTERVAL_MS` | Sửa (`0` tắt lịch) |
| 2 | `Component_Class_Design.md` §1 | Thêm `jobs/interval-job.ts` |
| 3 | `Component_Class_Design.md` §7 | Thêm "Chốt khi làm T3.4b" |
| 4 | `Processing_Flow.md` §6 | Thêm số truy vấn `HoldExpiryJob` |

- **Cũ:** §7 chỉ có một dòng bảng cho `HoldExpiryJob`; không nói `saga_log`, các lỗi ngoài `200`/`404`/`409`/`503`/`504`, khi `UPDATE` 0 dòng; `HOLD_EXPIRY_INTERVAL_MS` không tắt được.
- **Mới:** `saga_log CANCEL_PAYMENT_ORDER OK {status}` trong transaction `EXPIRED`; `409 ALREADY_PAID` chỉ log `info`; mọi lỗi khác (kể cả 4xx lạ) giữ `PENDING_PAYMENT`, lượt sau thử lại; `UPDATE` 0 dòng → dừng; `0` tắt lịch; số truy vấn mỗi đơn 4 (C20: 5), ≤ ngưỡng ghi 6; khung chạy định kỳ chung `IntervalJob`.
- **Lý do:** thiết kế chưa nêu; BR-09 (hủy link trước, nhả chỗ sau) đòi không nhả chỗ khi chưa chắc link đã hủy; T3.5 thêm hai job cùng khung. A duyệt 2026-11-25.

## [v1.3] — 2026-11-22

- **type:** MINOR
- **author:** hoang.lv (A chốt C20 và duyệt kế hoạch T3.3 cùng Claude)
- **summary:** Đóng `[cần xác nhận]` C20; chốt chi tiết bù trừ, đồng bộ listing, `SagaReconcileJob` khi làm T3.3. Không đổi route, mã lỗi, hợp đồng.

### Thay đổi

**1. C20 — listing từ chối khi rental đẩy trạng thái.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §8 | Đóng điểm mở |
| 2 | `Processing_Flow.md` §3 | Sửa dòng "Nhả chỗ (bù trừ)" |
| 3 | `Component_Class_Design.md` §8 test 17 | Sửa |

- **Cũ:** `409 LISTING_INVALID_STATUS` là `[cần xác nhận]`; test 17 "đẩy lại tới khi xong".
- **Mới:** mọi 4xx của listing khi đẩy trạng thái là kết cục cuối: đánh dấu đã đồng bộ, `saga_log SYNC_LISTING BUSINESS_ERROR` kèm `details`, log `warn`. Chỉ `503`/`504`/kết nối mới đẩy lại.
- **Lý do:** đẩy lại 4xx không bao giờ thành công, job lặp vô hạn. A chốt 2026-11-22 (`van-de-can-quyet-dinh.md` C20, mục D).

**2. Chi tiết T3.3.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `Component_Class_Design.md` §5, §7 | Thêm |
| 2 | `Processing_Flow.md` §6 | Thêm |
| 3 | `API_Spec.md` §5 | Thêm |

- **Mới:** giá trị `cancelled_reason`; `saga_log` bước lỗi ghi trong transaction bù trừ; đánh dấu đã đồng bộ chỉ khi đích chưa đổi; lỗi tạm không ghi `saga_log`; `@nestjs/schedule` 6.1.3 (12.x là ESM thuần); bỏ lượt khi lượt trước chưa xong, 50 đơn mỗi phần; `SAGA_RECONCILE_INTERVAL_MS=0` tắt lịch; số truy vấn nhánh bù trừ 7 (A chấp nhận).
- **Lý do:** thiết kế chưa nêu; A duyệt kế hoạch T3.3 2026-11-22.

## [v1.2] — 2026-11-20

- **type:** MINOR
- **author:** hoang.lv (A chốt khi duyệt kế hoạch T2.3)
- **summary:** Thêm một điểm `[cần xác nhận]`: cách rental xử lý `409 LISTING_INVALID_STATUS` khi đẩy đích `AVAILABLE`. Không đổi hành vi đã chốt.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §8 | Thêm |
| 2 | `Processing_Flow.md` §3 (tách dòng "Nhả chỗ", thêm dòng `409`) | Sửa |
| 3 | `Component_Class_Design.md` §8 (test 17, chú thích) | Sửa |

- **Cũ:** "Nhả chỗ (bù trừ) | listing lỗi" và test 17 coi mọi lỗi đồng bộ listing là đẩy lại tới khi xong.
- **Mới:** lỗi kết nối, `503`, `504` vẫn đẩy lại; `409 LISTING_INVALID_STATUS` khi đích `AVAILABLE` (tin đã giao cho đơn khác) ghi `[cần xác nhận]`: đề xuất kết cục cuối, không retry, đánh dấu đã đồng bộ, `saga_log BUSINESS_ERROR`, log `warn`.
- **Lý do:** `RE.LISTING` v1.4 (§2.2) định nghĩa khi nào listing trả `409` cho `PUT /internal/listings/:id/status`; nếu rental coi mọi lỗi là tạm thời thì job (b) lặp mãi trên tin không còn thuộc đơn. Chưa quyết, không sửa rental ở T2.3; xử lý ở T3.x.

### File design đã sửa

- `API_Spec.md` §8 (mới)
- `Processing_Flow.md` §3
- `Component_Class_Design.md` §8
- Header 3 file: v1.1 → v1.2

### Ảnh hưởng

- rental (C, T3.3): chốt cách xử lý trước khi viết `ListingSyncService`. Listing (T2.3) không phụ thuộc quyết định này.
- `contracts/`: không đổi.

## [v1.1] — 2026-11-16

- **type:** MINOR
- **author:** hoang.lv (A chốt cùng nhóm; người phụ trách code xem lại khi nhận task)
- **summary:** Chốt tham số job, phân loại kết quả lời gọi theo outcome của template, mã lỗi listing.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §5, §7 | Sửa |
| 2 | `Component_Class_Design.md` §3, §6, §7, §9 | Sửa |

- **Cũ:** các điểm `[cần xác nhận]` ở những mục trên.
- **Mới:** giá trị đã chốt, tóm ở mục "Đã chốt 2026-11-16" cuối `API_Spec.md`.
- **Lý do:** chốt trước khi code; ghi ở `implementation/van-de-can-quyet-dinh.md` mục D ngày 2026-11-16.

### File design đã sửa

- `API_Spec.md` §5, §7
- `Component_Class_Design.md` §3, §6, §7, §9
- Header 3 file: v1.0 → v1.1

### Ảnh hưởng

- rental (C, T3.2–T3.4); phụ thuộc sửa `InternalHttpService` của template (A, bước 0 T1.2).
