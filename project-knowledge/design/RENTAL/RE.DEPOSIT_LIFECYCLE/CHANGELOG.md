# RE.DEPOSIT_LIFECYCLE — Nhật ký thay đổi thiết kế

> Tạo ở lần sửa đầu tiên sau baseline v1.0 (`standards/design-standards.md §9`). Mục mới lên đầu, không sửa mục cũ.

## [v1.4] — 2026-12-04

- **type:** MINOR
- **author:** Claude (B yêu cầu và duyệt kế hoạch 2026-12-04; [cần xác nhận] A — task ngoài kế hoạch)
- **summary:** Thêm luồng trả phòng: người thuê yêu cầu, chủ trọ xác nhận, tin `RENTED → AVAILABLE`. Không đổi trạng thái tiền của đơn.

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1: route 8, 9, 10; thứ tự kiểm tra; mục "Trả phòng" trong phần chốt | Thêm |
| 2 | `API_Spec.md` §3 (listing `AVAILABLE` sau trả phòng), §4 (2 sự kiện phát), §5 (mã lỗi), §7 (2 cột) | Thêm |

- **Cũ:** đơn `RELEASED`/`WITHDRAWN` giữ tin `RENTED` mãi, không có đường cho thuê lại.
- **Mới:** `POST/DELETE /deposits/:id/move-out-request` (người thuê), `POST /deposits/:id/confirm-move-out` (chủ tin);
  cột `move_out_requested_at`, `moved_out_at`; `allowedActions` thêm `REQUEST_MOVE_OUT`, `CANCEL_MOVE_OUT`,
  `CONFIRM_MOVE_OUT`; mã `409 RENTAL_MOVE_OUT_MAINTENANCE_OPEN`; sự kiện `rental.move-out-requested`, `rental.moved-out`.
- **Lý do:** B cần hoàn thiện vòng đời thuê cho demo (người thuê rời đi thì phòng cho thuê lại được). Chặn trả phòng khi
  còn bảo trì mở theo chốt của B: phòng phải hết việc sửa chữa mới được trả.

### File design đã sửa

- `API_Spec.md` §1, §3, §4, §5, §7
- Header 3 file: v1.3 → v1.4
- Liên quan: `RE.LISTING/API_Spec.md §2.2` (cặp `RENTED → AVAILABLE`), `RE.MESSAGING/API_Spec.md §3`, `RE.NOTIFICATION/API_Spec.md §2`

### Ảnh hưởng

- rental: migration, entity, `deposit-state.ts`, `DepositLifecycleService`, controller, DTO, lỗi, bảo trì (chặn tạo mới).
- listing: bảng chuyển trạng thái. notification: 2 mẫu thông báo. `contracts/`: listing-internal, 2 schema sự kiện.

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
