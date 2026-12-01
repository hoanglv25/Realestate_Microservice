---
dev: dotrungthong0703 (C — Đỗ Trung Thông)
updated: 2026-12-01
---

## Nhật ký quyết định trong phiên

> Quyết định kỹ thuật **nhẹ** khi code: chọn cách A thay B, đặt tên, đánh đổi nhỏ.
> Khác ADR ở `project-knowledge/decisions/` (quyết định kiến trúc, cấp dự án). Quyết định ảnh hưởng cả nhóm → nâng thành ADR.

| Ngày | Quyết định | Lý do | Phương án đã loại |
|---|---|---|---|
| 2026-12-01 | T4.4b: làm lại chat trên `develop` mới, bản cũ giữ ở nhánh máy `backup/T4.4-chat-old` | `develop` đã có notification (T4.2) và `RealtimeGateway` (T4.4a); bản cũ tự dựng service, gateway và trùng mốc migration `1737…` | Merge bản cũ (xung đột ~150 file) |
| 2026-12-01 | T4.4b: phòng nhận `message` = `user:<id>` từng người tham gia, `SUPPORT` thêm `role:ADMIN`, gói trong `messageRooms` | C40 chưa chốt; đây là đề xuất (a) của A, không sửa gateway | Phòng `conversation:<id>` (gateway không join), client tự `join` |
| 2026-12-01 | T4.4b: `assertCanRead` trả luôn `participantIds` (ARRAY subquery) | Route 4 vẫn 3 truy vấn | Truy vấn người tham gia riêng |
| 2026-12-01 | T4.4b: `upsertUserSnapshot` là hàm thuần, `DomainEventsHandler` gọi khi `identity.registered` | C36 một handler mỗi loại; tránh vòng module notification ⇄ chat | Provider inject vào `NotificationModule` (`forwardRef`) |
| 2026-12-01 | T4.4b: `payload-rules` kiểm thêm `role` của `identity.registered` | Chat ghi `role` vào `user_snapshots` (cột NOT NULL) | Không kiểm, lỗi DB lúc ghi |
| 2026-12-01 | T4.4b: bỏ "đang nhập" | Bàn giao ghi không thêm `@SubscribeMessage`; người dùng chọn bỏ | Sửa `RE.CHAT` thêm `typing` (cần A) |
