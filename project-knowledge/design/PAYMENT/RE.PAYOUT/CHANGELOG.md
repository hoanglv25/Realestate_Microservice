# RE.PAYOUT — Nhật ký thay đổi thiết kế

> Tạo ở lần sửa đầu tiên sau baseline v1.0 (`standards/design-standards.md §9`). Mục mới lên đầu, không sửa mục cũ.

## [v1.5] — 2026-12-02

- **type:** MINOR
- **author:** Claude (A duyệt kế hoạch 2026-12-02; ghi lại phần payout của PR #53 đã merge)
- **summary:** Chủ trọ xem chứng từ chuyển khoản (`receiptUrl`) và xác nhận đã nhận tiền của lệnh rút (route 15, cột `owner_confirmed_at`). Chỉ thêm, không đổi route, mã lỗi cũ.

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1 route 15 `POST /api/v1/withdrawals/:id/confirm-received`, §1.6 | Thêm |
| 2 | `API_Spec.md` §1.4 route 3, 4: trường `receiptUrl`, `ownerConfirmedAt` | Thêm |
| 3 | `API_Spec.md` §7 DDL `withdrawal_requests.owner_confirmed_at` | Thêm |
| 4 | `Component_Class_Design.md` §2 `confirmReceived()`, §4 test 18, 19 | Thêm |
| 5 | `Processing_Flow.md` §1 bước chủ trọ xem chứng từ, xác nhận | Thêm |

- **Cũ:** chủ trọ không xem được chứng từ quản trị viên tải lên khi hoàn tất lệnh rút; không có mốc chủ trọ nhận tiền.
- **Mới:** danh sách lệnh rút (route 3, 4) kèm link presigned GET tới chứng từ và `ownerConfirmedAt`; chủ trọ xác nhận đã nhận tiền bằng route 15 (chỉ ghi mốc, không đổi trạng thái, ví, sự kiện). Migration `1765000000000-add-withdrawal-owner-confirmed`.
- **Lý do:** FE (B) cần cho chủ trọ xem chứng từ (minh bạch BR-17) và nút "đã nhận tiền" để đối soát; code đã merge ở PR #53 trước khi có thiết kế — mục này ghi lại cho khớp (A duyệt 2026-12-02). Nhánh "chưa nhận được" là khiếu nại, ngoài phạm vi (B7).

### File design đã sửa

- `API_Spec.md` §1, §1.4, §1.6, §7
- `Component_Class_Design.md` §2, §4
- `Processing_Flow.md` §1
- Header 3 file: v1.4 → v1.5

### Ảnh hưởng

- payment: `withdrawals.controller.ts`, `withdrawal.service.ts`, `payout-query.service.ts`, `dto/payout.dto.ts`, entity, migration `1765000000000` (đã merge ở PR #53; task này bỏ các `[cần xác nhận]`).
- Gateway: không đổi (`/api/v1/withdrawals/*` đã định tuyến tới payment, quyền landlord).

## [v1.4] — 2026-11-28

- **type:** PATCH
- **author:** Claude (T1.6, A duyệt kế hoạch 2026-11-28)
- **summary:** API nội bộ cần header `X-Internal-Token`, chỉ rental được gọi (ADR-0017, C30). Không đổi route, body, mã lỗi nghiệp vụ.

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §2 (ghi chú xác thực), bảng biến môi trường | Thêm |

- **Cũ:** route nội bộ `@Public()`, tin mạng Docker.
- **Mới:** `@InternalApi('rental')`; lỗi xác thực `401 INTERNAL_AUTH_INVALID`, `403 INTERNAL_CALLER_FORBIDDEN`, `503 INTERNAL_AUTH_NOT_CONFIGURED` (mã kỹ thuật của template, `RE.SERVICE_TEMPLATE` v2.3). Biến bắt buộc: `INTERNAL_CALLER_TOKENS`, `INTERNAL_AUTH_TOKEN`.
- **Lý do:** review 2026-11-28 (C1): service con lỡ có URL công khai là lộ API nội bộ. PATCH vì bên gọi đúng cấu hình không thấy khác biệt.

### File design đã sửa

- `API_Spec.md` §2, bảng biến
- Header 3 file: v1.3 → v1.4

### Ảnh hưởng

- Controller nội bộ, `config/*.env.ts`, `contracts/openapi/`, test hạ tầng của API nội bộ.

## [v1.3] — 2026-11-25

- **type:** MINOR
- **author:** hoang.lv (A duyệt kế hoạch T3.6 B1–B12)
- **summary:** Đóng §9.1 (quản trị viên xem tài khoản người nhận); chốt chi tiết để code T3.6.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1 (route 13, 14), §1.1, §1.2, §1.3, §1.4, §1.5, §2, §4, §6, §8a, §9 | Thêm / Sửa |
| 2 | `Component_Class_Design.md` §1, §4 (test 15–17), §5 | Thêm |
| 3 | `Processing_Flow.md` §2 | Sửa |
| 4 | `API_Spec.md` §7: index danh sách route 3, 4, 5, 12 | Thêm |

- **Cũ:** §9.1 `[cần xác nhận]`; thiết kế chưa nêu: kiểm byte đầu chứng từ, công thức rút đơn `REFUNDED` khi có nhiều yêu cầu hoàn, chống đua tạo lệnh rút, yêu cầu cũ `REJECTED`, sự kiện khi hoàn `SYSTEM`, truy vấn route 1, 11, 12, nội dung `audit_log`, ràng buộc `reason`, trạng thái nguồn của từ chối / thất bại, biến môi trường bắt buộc, index cho danh sách route 3, 4, 5, 12.
- **Mới:** route 13, 14 lấy `bankAccount` từ identity lúc xem (không lưu); các điểm trên chốt theo `API_Spec §8a`.
- **Lý do:** kế hoạch T3.6 (A duyệt 2026-11-25; index theo code-review, A chọn sửa trong T3.6); ghi ở `implementation/van-de-can-quyet-dinh.md` mục D.

### File design đã sửa

- `API_Spec.md`, `Component_Class_Design.md`, `Processing_Flow.md`
- Header 3 file: v1.2 → v1.3

### Ảnh hưởng

- payment (T3.6). Gateway đã phủ `/admin/withdrawals/*`, `/admin/refund-requests/*`. `contracts/` không đổi (route 13, 14 là API công khai). identity không đổi.

## [v1.2] — 2026-11-18

- **type:** MINOR
- **author:** hoang.lv
- **summary:** Ghi `[cần xác nhận]` về cách quản trị viên xem tài khoản nhận tiền của người thuê khi hoàn.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §9 | Thêm |

- **Cũ:** không nói quản trị viên lấy tài khoản người thuê ở đâu khi hoàn.
- **Mới:** `[cần xác nhận]` kèm đề xuất (gọi API nội bộ identity; chưa khai thì hỏi qua chat `SUPPORT`).
- **Lý do:** phát sinh khi chốt thời điểm khai tài khoản nhận tiền ở T2.1 (`RE.IDENTITY` v2.1).

### File design đã sửa

- `API_Spec.md` §9
- Header 3 file: v1.1 → v1.2

### Ảnh hưởng

- payment (C, T3.6): chốt thiết kế chi tiết khi làm T3.6. `contracts/` không đổi.

## [v1.1] — 2026-11-16

- **type:** MINOR
- **author:** hoang.lv (A chốt cùng nhóm; người phụ trách code xem lại khi nhận task)
- **summary:** Chốt cách tính 70%, tải chứng từ multipart, sự kiện khi hoàn thất bại.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1, §2, §6, §8 | Sửa |
| 2 | `Component_Class_Design.md` §4, §5 | Sửa |

- **Cũ:** các điểm `[cần xác nhận]` ở những mục trên.
- **Mới:** giá trị đã chốt, tóm ở mục "Đã chốt 2026-11-16" cuối `API_Spec.md`.
- **Lý do:** chốt trước khi code; ghi ở `implementation/van-de-can-quyet-dinh.md` mục D ngày 2026-11-16.

### File design đã sửa

- `API_Spec.md` §1, §2, §6, §8
- `Component_Class_Design.md` §4, §5
- Header 3 file: v1.0 → v1.1

### Ảnh hưởng

- payment (C, T3.6). `contracts/` không đổi.
