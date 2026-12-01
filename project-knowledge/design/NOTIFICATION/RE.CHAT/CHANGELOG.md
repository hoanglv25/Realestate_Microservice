# RE.CHAT — Nhật ký thay đổi thiết kế

> Tạo ở lần sửa đầu tiên sau baseline v1.0 (`standards/design-standards.md §9`). Mục mới lên đầu, không sửa mục cũ.

## [v1.2] — 2026-12-01

- **type:** MINOR
- **author:** hoang.lv (A chốt khi lập kế hoạch T4.4a)
- **summary:** Chốt transport WebSocket-only, không CORS; nêu thành phần RealtimeGateway dùng chung.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §3 (3 dòng mới; dòng "Xác thực", "Phòng") | Thêm, Sửa |

- **Cũ:** §3 không nói transport; `PHASE-4.md` T4.4a ghi "CORS theo biến môi trường". Phòng chỉ có `user:`, `conversation:`; không nói token kiểm ở đâu.
- **Mới:** Chỉ transport `websocket`, không CORS; dữ liệu `notification` = `NotificationDto`; `RealtimeGateway` ở `src/notification/realtime/`. Thêm phòng `role:ADMIN` (đã có ở `RE.NOTIFICATION §1`). Token kiểm ở middleware bắt tay → `connect_error` với mã lỗi có sẵn (tránh lỡ thông báo khi client đã "connected" mà chưa join phòng).
- **Lý do:** Gateway chỉ chuyển tiếp upgrade `/ws`; polling HTTP bị `AccessGuard` chặn `401`. Xác thực bằng token nên không có rủi ro giả mạo kết nối kiểu cookie (C39).

### File design đã sửa

- `API_Spec.md` §3
- Header 3 file: v1.1 → v1.2

### Ảnh hưởng

- notification (A, T4.4a): `RealtimeGateway`.
- Chat (T4.4b): client tin nhắn cũng `transports: ['websocket']`; đẩy `message` qua `RealtimeGateway.emitToRoom`.

## [v1.1] — 2026-11-16

- **type:** MINOR
- **author:** hoang.lv (A chốt cùng nhóm; người phụ trách code xem lại khi nhận task)
- **summary:** Chốt loại hội thoại, kênh hỗ trợ, tên hiển thị từ bản chụp, WebSocket.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1, §3, §4, §5 | Sửa |
| 2 | `Component_Class_Design.md` §4 | Sửa |

- **Cũ:** các điểm `[cần xác nhận]` ở những mục trên.
- **Mới:** giá trị đã chốt, tóm ở mục "Đã chốt 2026-11-16" cuối `API_Spec.md`.
- **Lý do:** chốt trước khi code; ghi ở `implementation/van-de-can-quyet-dinh.md` mục D ngày 2026-11-16.

### File design đã sửa

- `API_Spec.md` §1, §3, §4, §5
- `Component_Class_Design.md` §4
- Header 3 file: v1.0 → v1.1

### Ảnh hưởng

- notification (A, T4.4): bảng mới `user_snapshots`, handler `identity.registered` ghi bản chụp.
