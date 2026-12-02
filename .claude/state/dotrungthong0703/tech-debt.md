---
dev: dotrungthong0703 (C — Đỗ Trung Thông)
updated: 2026-12-01
---

## Nợ kỹ thuật

| # | Ngày | Mô tả | Ảnh hưởng | Hướng xử lý | Trạng thái |
|---|---|---|---|---|---|
| 1 | 2026-12-01 | Admin đã tham gia hội thoại `SUPPORT` nhận `message` hai lần (phòng `user:` và `role:ADMIN`, `emitToRoom` gọi từng phòng) | Web bỏ trùng theo `id` nên không thấy; client khác có thể hiện hai lần | Đã sửa 2026-12-02: `ChatGateway.emit(rooms[])` gửi một lần qua server chung, không sửa gateway của A; test "đúng MỘT lần" | Đã xong |
| 2 | 2026-12-01 | `RE.CHAT §3` ghi phòng `conversation:<id>`, code dùng `user:<id>` | Lệch thiết kế tạm | Đã sửa `RE.CHAT §3` ở v1.3 (C40 chốt a) | Đã xong |
| 3 | 2026-12-02 | Online và `lastSeenAt` trong bộ nhớ | Khởi động lại mất "lần cuối hoạt động"; nhiều instance sai | Adapter Redis khi scale | Mở |
