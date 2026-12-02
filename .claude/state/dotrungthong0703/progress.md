---
dev: dotrungthong0703 (C — Đỗ Trung Thông)
task: T4.4b Chat
updated: 2026-12-01
---

## Tiến độ T4.4b

- [x] Sao lưu bản cũ (`backup/T4.4-chat-old`), nhánh `feature/T4.4b-chat` từ `develop` `04505e1`
- [x] Migration `1738000000000-create-chat.ts`
- [x] `src/chat/` chép từ backup, sửa theo `RealtimeGateway`; `ChatModule` vào `app.module.ts`
- [x] `user_snapshots` qua `DomainEventsHandler` (C36); `payload-rules` kiểm `role`
- [x] Test: unit 258/258, e2e 116/116, infra 50/50 (chat 10/10), lint, format:check, build sạch
- [x] Walkthrough `RE_Notification_Code_Walkthrough.md` cập nhật T4.4b
- [x] code-review 5 chiều: không CRITICAL/MAJOR; 2 MINOR ghi `tech-debt.md`
- [x] Commit T4.4b (không push)
- [x] C40 chốt (a) ở RE.CHAT v1.3
- [x] v1.3: đang nhập, đã xem, online (BE + web), test đủ
- [x] Commit v1.3 (không push)
