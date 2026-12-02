# RE.DEPOSIT_LIFECYCLE — Nhật ký thay đổi thiết kế

> Tạo ở lần sửa đầu tiên sau baseline v1.0 (`standards/design-standards.md §9`). Mục mới lên đầu, không sửa mục cũ.

## [v2.0] — 2026-12-02

- **type:** MAJOR
- **author:** Claude (A duyệt kế hoạch 2026-12-02; chốt lại B2 sau PR #53)
- **summary:** Bỏ bước chủ trọ xác nhận đơn (BR-11 sửa): đơn hiện ở phía chủ trọ ngay khi quản trị viên bàn giao, rút tiền không cần mốc xác nhận; xóa route 7, mã `RENTAL_NOT_HANDED_OVER`, lý do `NOT_ACKNOWLEDGED`, trường `sellerAcknowledgedAt`.

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1 route 1, route 2, "Chốt khi làm T3.5" | Sửa |
| 2 | `API_Spec.md` §1 route 7 `POST /api/v1/deposits/:id/acknowledge` + 2 dòng "Thứ tự kiểm tra" | Xóa |
| 3 | `API_Spec.md` §1 `allowedActions` bỏ `ACKNOWLEDGE`; `DepositDto` bỏ `sellerAcknowledgedAt` | Xóa |
| 4 | `API_Spec.md` §2 bảng BR-15: `RELEASED` chỉ cần bàn giao; bỏ `NOT_ACKNOWLEDGED` | Sửa |
| 5 | `API_Spec.md` §5 catalog bỏ `RENTAL_NOT_HANDED_OVER` | Xóa |
| 6 | `Processing_Flow.md` §1 bỏ bước `acknowledge` | Sửa |
| 7 | `Component_Class_Design.md` §2 bỏ `acknowledge()`; §8 test 11 bỏ, test 12 sửa | Sửa |

- **Cũ:** quản trị viên bàn giao (`admin_confirmed_at`) → chủ trọ mở đơn bấm xác nhận (`seller_acknowledged_at`) → đơn mới vào danh sách của chủ trọ; đơn `RELEASED` rút được khi đủ hai mốc (`NOT_HANDED_OVER`, `NOT_ACKNOWLEDGED`).
- **Mới:** bàn giao = quản trị viên xác nhận đã nhận đủ tiền cọc; từ đó đơn có trong danh sách và chi tiết của chủ trọ (cùng điều kiện với `canView`); đơn `RELEASED` rút được khi đã bàn giao (`NOT_HANDED_OVER`). Đơn `REFUNDED` giữ nguyên (không cần bàn giao). Cột `deposits.seller_acknowledged_at` bị xóa (`RE.DEPOSIT_SAGA` v2.0).
- **Lý do:** mốc xác nhận chỉ chặn chính chủ trọ (không có sự kiện, thông báo, `audit_log`, hạn hay hậu quả cho người thuê); giữ phòng đã do tin `DEPOSITED` đảm bảo; bằng chứng chủ trọ biết đơn đã có ở `notifications.read_at` và lệnh rút. FE đã bỏ nút xác nhận; PR #53 đã đổi route 1 và điều kiện rút. A chốt lại B2: bỏ bước này, sửa báo cáo cuối kỳ (`implementation/van-de-can-quyet-dinh.md` B2).

### File design đã sửa

- `API_Spec.md` §1, §2, §5
- `Processing_Flow.md` §1
- `Component_Class_Design.md` §2, §8
- Header 3 file: v1.3 → v2.0

### Ảnh hưởng

- rental: `deposits.controller.ts` (xóa route 7), `deposit-lifecycle.service.ts`, `deposit-query.service.ts`, `domain/deposit-state.ts`, `dto/deposit.dto.ts`, `errors/rental.errors.ts`, entity + migration xóa cột, test unit và `deposit-lifecycle.infra-spec.ts`.
- `contracts/openapi/rental-internal.v1.yaml`: enum `missing` bỏ `NOT_ACKNOWLEDGED` (thu hẹp giá trị trả về; bên gọi duy nhất là payment, chỉ chuyển tiếp chuỗi).
- payment: type `EligibilityMissing`, tài liệu `PAYMENT_WITHDRAWAL_NOT_ELIGIBLE`.
- FE: không gọi route 7, không đọc `sellerAcknowledgedAt`, `ACKNOWLEDGE`.
- Báo cáo cuối kỳ: BR-11, BR-15, Bảng 3.5 (cột `seller_acknowledged_at`), Bảng 3.9 (thao tác chủ trọ xác nhận).

## [v1.3] — 2026-11-28

- **type:** PATCH
- **author:** Claude (T1.6, A duyệt kế hoạch 2026-11-28)
- **summary:** API nội bộ cần header `X-Internal-Token`, chỉ payment được gọi (ADR-0017, C30). Không đổi route, body, mã lỗi nghiệp vụ.

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §2 (ghi chú xác thực), bảng biến môi trường | Thêm |

- **Cũ:** route nội bộ `@Public()`, tin mạng Docker.
- **Mới:** `@InternalApi('payment')`; lỗi xác thực `401 INTERNAL_AUTH_INVALID`, `403 INTERNAL_CALLER_FORBIDDEN`, `503 INTERNAL_AUTH_NOT_CONFIGURED` (mã kỹ thuật của template, `RE.SERVICE_TEMPLATE` v2.3). Biến bắt buộc: `INTERNAL_CALLER_TOKENS`, `INTERNAL_AUTH_TOKEN`.
- **Lý do:** review 2026-11-28 (C1): service con lỡ có URL công khai là lộ API nội bộ. PATCH vì bên gọi đúng cấu hình không thấy khác biệt.

### File design đã sửa

- `API_Spec.md` §2, bảng biến
- Header 3 file: v1.2 → v1.3

### Ảnh hưởng

- Controller nội bộ, `config/*.env.ts`, `contracts/openapi/`, test hạ tầng của API nội bộ.

## [v1.2] — 2026-11-25

- **type:** MINOR
- **author:** hoang.lv (A duyệt kế hoạch T3.5 cùng Claude, B1–B10)
- **summary:** Chốt chi tiết khi làm T3.5: quyền xem đơn của chủ trọ, `allowedActions`, nội dung đơn trả về, lọc và phân trang, gửi lại yêu cầu hoàn, đồng bộ tin, `DeadlineJob`, job (c), nội dung `audit_log`, 2 index, `0` tắt lịch. Không đổi route, mã lỗi, hợp đồng.

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1 | Thêm "Chốt khi làm T3.5" |
| 2 | `API_Spec.md` §6 | Sửa (`0` tắt lịch) |
| 3 | `API_Spec.md` §7 | Thêm nội dung `audit_log`, 2 index |
| 4 | `Component_Class_Design.md` §4, §4a | Thêm |

- **Cũ:** "landlord chủ tin sau khi xác nhận bàn giao" (route 2) không rõ là sau bàn giao hay sau khi chủ trọ xác nhận; `allowedActions`, nội dung đơn, lọc route 5, cách xử lý khi gửi yêu cầu hoàn lỗi, `DeadlineJob`, job (c) chưa nêu chi tiết; DDL không có index cho route 5 và job (c).
- **Mới:** xem `API_Spec §1` "Chốt khi làm T3.5", `§7`, `Component_Class_Design §4a`.
- **Lý do:** thiết kế chưa nêu; chủ trọ phải mở được đơn để xác nhận (route 7); `non-functional-standards §1` bắt buộc index cột lọc của API danh sách. A duyệt 2026-11-25.

## [v1.1] — 2026-11-16

- **type:** MINOR
- **author:** hoang.lv (A chốt cùng nhóm; người phụ trách code xem lại khi nhận task)
- **summary:** Chốt bàn giao khi đã RELEASED, rental không nghe sự kiện rút, chu kỳ job.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1, §4, §6, §8 | Sửa |

- **Cũ:** các điểm `[cần xác nhận]` ở những mục trên.
- **Mới:** giá trị đã chốt, tóm ở mục "Đã chốt 2026-11-16" cuối `API_Spec.md`.
- **Lý do:** chốt trước khi code; ghi ở `implementation/van-de-can-quyet-dinh.md` mục D ngày 2026-11-16.

### File design đã sửa

- `API_Spec.md` §1, §4, §6, §8
- Header 3 file: v1.0 → v1.1

### Ảnh hưởng

- rental (C, T3.5). `definitions.json` không đổi (hai khóa vốn chưa bind).
