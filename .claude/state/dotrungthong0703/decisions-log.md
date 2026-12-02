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
| 2026-12-02 | v1.3: `ChatGateway` riêng cùng `path: /ws` thay vì sửa `RealtimeGateway` | NestJS dùng chung server khi cùng cổng + đường dẫn; một kết nối; không đụng code A | Thêm `@SubscribeMessage` vào gateway của A |
| 2026-12-02 | v1.3: đã xem = mốc `last_read_at` mỗi người | Một dòng mỗi người mỗi hội thoại; đếm chưa đọc một subquery | Bảng đã đọc theo từng tin |
| 2026-12-02 | v1.3: online đếm socket trong bộ nhớ, chỉ báo khi 0 ↔ 1 | Đủ cho một instance; nhiều tab không báo lại | Lưu DB / Redis (chưa cần) |
| 2026-12-02 | Sự kiện chat gửi qua `ChatGateway.emit(rooms[])` thay vì `RealtimeGateway.emitToRoom` từng phòng | `server.to([...])` tự bỏ trùng: admin vừa ở `user:` vừa ở `role:ADMIN` chỉ nhận một lần; không sửa code A | Sửa `emitToRoom` nhận `string[]` (code A) |
| 2026-12-02 | RE.CHAT v1.4: admin mở `SUPPORT` (route 5) là thành người tham gia (`INSERT … ON CONFLICT DO UPDATE`) | Admin không phải nhắn thêm chỉ để hết chưa đọc; người dùng thấy "Đã xem" | Nút "Đã xử lý" (trạng thái phiếu, công sức lớn hơn) — người dùng chọn A |
