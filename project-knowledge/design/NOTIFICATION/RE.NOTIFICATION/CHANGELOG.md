# RE.NOTIFICATION — Nhật ký thay đổi thiết kế

> Tạo ở lần sửa đầu tiên sau baseline v1.0 (`standards/design-standards.md §9`). Mục mới lên đầu, không sửa mục cũ.

## [v1.5] — 2026-12-04

- **type:** MINOR
- **author:** Claude (B yêu cầu và duyệt kế hoạch 2026-12-04; [cần xác nhận] A — task ngoài kế hoạch)
- **summary:** Thêm 2 loại thông báo của luồng trả phòng: `MOVE_OUT_REQUESTED` (chủ trọ), `MOVED_OUT` (người thuê).

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md §2` (bảng sự kiện → thông báo) | Thêm |

- **Lý do:** `RE.DEPOSIT_LIFECYCLE` v1.4, `RE.MESSAGING` v1.4.

### File design đã sửa

- `API_Spec.md §2`; header 3 file v1.4 → v1.5

### Ảnh hưởng

- `message-templates.ts`, `payload-rules.ts` và test. Không đổi route, DDL.

## [v1.4] — 2026-12-01

- **type:** MINOR
- **author:** hoang.lv (A chốt khi lập kế hoạch T4.4a)
- **summary:** Chốt cơ chế đẩy sau commit: handler trả hàm AfterCommit, consumer gọi sau khi commit.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §3 (đoạn "Cơ chế") | Thêm |
| 2 | `Component_Class_Design.md` §1 (ghi chú `realtime/`) | Sửa |

- **Cũ:** "đẩy sau commit" chưa nói làm bằng gì; template chưa có móc sau commit.
- **Mới:** Handler trả `AfterCommit`; consumer gọi khi commit và không trùng; `RealtimeGateway.emitNotifications` theo phòng; lỗi đẩy chỉ `warn`.
- **Lý do:** Đẩy trong transaction có thể báo thông báo không tồn tại khi rollback; đẩy sau commit giữ đúng "thông báo không quyết định nghiệp vụ".

### File design đã sửa

- `API_Spec.md` §3
- `Component_Class_Design.md` §1
- Header 3 file: v1.3 → v1.4

### Ảnh hưởng

- notification (A, T4.4a): `createMany` trả dòng vừa chèn, `DomainEventsHandler` trả hàm đẩy.
- `RE.MESSAGING` v1.3: kiểu `EventHandler` mới.

## [v1.3] — 2026-11-30

- **type:** MINOR
- **author:** hoang.lv (A chốt khi lập kế hoạch T4.3)
- **summary:** Chốt cách kiểm payload ở phía nhận: quy tắc viết tay cho trường đang dùng, bỏ qua trường lạ, đối chiếu schema bằng test.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §9 mới | Thêm |
| 2 | `Component_Class_Design.md` §1 (`events/payload-rules.ts`) | Thêm |

- **Cũ:** test 3 ("payload sai schema → DLQ") chưa nói kiểm bằng gì; T4.2 chỉ kiểm có id người nhận.
- **Mới:** `checkPayload` theo `payload-rules.ts`; sai → `NonRetryableEventError` → DLQ; trường lạ được bỏ qua.
- **Lý do:** `contracts/events/README.md` yêu cầu consumer bỏ qua trường lạ; schema `additionalProperties: false` dùng lúc chạy sẽ đẩy sự kiện hợp lệ vào DLQ khi bên phát thêm trường; image không có `contracts/` (C37).

### File design đã sửa

- `API_Spec.md` §9
- `Component_Class_Design.md` §1
- Header 3 file: v1.2 → v1.3

### Ảnh hưởng

- notification (A, T4.3): thêm `payload-rules.ts`, `message-templates.ts` gọi `checkPayload`.

## [v1.2] — 2026-11-30

- **type:** MINOR
- **author:** hoang.lv (A chốt khi lập kế hoạch T4.2)
- **summary:** Chốt `data.deepLink` từng loại thông báo; xếp đẩy WebSocket vào T4.4a, bản chụp người dùng vào chat.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §2 (cột `data.deepLink`), §3, §8 mới | Sửa, thêm |
| 2 | `Component_Class_Design.md` §1 (ghi chú `realtime/`) | Sửa |

- **Cũ:** chỉ có ví dụ `deepLink` `/deposits/uuid` ở §1; §3 không nói task nào làm đẩy WebSocket.
- **Mới:** bảng `deepLink` cho 18 sự kiện; đẩy WebSocket ở T4.4a (A, ngay sau T4.2), chat dùng lại; `user_snapshots` thuộc chat.
- **Lý do:** test 1 (`Component_Class_Design.md §3`) kiểm `deepLink` mỗi loại; chat do người khác làm trong cùng service (`van-de-can-quyet-dinh.md` C35, C36).

### File design đã sửa

- `API_Spec.md` §2, §3, §8
- `Component_Class_Design.md` §1
- Header 3 file: v1.1 → v1.2

### Ảnh hưởng

- notification (A, T4.2): `message-templates.ts` theo bảng §2; không có `realtime/`.
- T4.4a (A): `RealtimeGateway`, móc sau commit (sửa `_template-nest`, chép sang service, ADR-0014).
- Chat (T4.4b): dùng `RealtimeGateway`; ghi `user_snapshots` qua `identity.registered` theo §8.3.

## [v1.1] — 2026-11-16

- **type:** MINOR
- **author:** hoang.lv (A chốt cùng nhóm; người phụ trách code xem lại khi nhận task)
- **summary:** Chốt thông báo theo vai trò cho quản trị viên, mã 404, cơ chế đẩy sau commit.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1, §2, §3, §6, §7 | Sửa |
| 2 | `Component_Class_Design.md` §2, §4 | Sửa |

- **Cũ:** các điểm `[cần xác nhận]` ở những mục trên.
- **Mới:** giá trị đã chốt, tóm ở mục "Đã chốt 2026-11-16" cuối `API_Spec.md`.
- **Lý do:** chốt trước khi code; ghi ở `implementation/van-de-can-quyet-dinh.md` mục D ngày 2026-11-16.

### File design đã sửa

- `API_Spec.md` §1, §2, §3, §6, §7
- `Component_Class_Design.md` §2, §4
- Header 3 file: v1.0 → v1.1

### Ảnh hưởng

- notification (A, T4.2): DDL `notifications` thêm `recipient_role`, `user_id` cho phép null.
