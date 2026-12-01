---
task: T4.4a Đẩy thông báo realtime (Socket.IO /ws)
updated: 2026-12-01
percent: 90
---

## Đang làm
- A commit, push, PR.

## Đã xong (phiên này)
- Thiết kế: `RE.CHAT` v1.2 (transport websocket-only, phòng `role:ADMIN`, kiểm token ở middleware bắt tay → `connect_error` với mã AUTH_* có sẵn), `RE.NOTIFICATION` v1.4, `RE.MESSAGING` v1.3 (móc `AfterCommit`); C39.
- Template `messaging`: `EventHandler` trả `void | AfterCommit`; `EventConsumer` chạy sau commit, bỏ qua khi trùng/lỗi, lỗi trong hàm → warn. +6 test (14/14). Chép 6 service, `diff` = 0.
- `test` 7 gói: chỉ `env.bootstrap.spec` lỗi (tech-debt #18, máy ảo); `tsc --noEmit` 7 gói 0 lỗi.
- notification: `createMany` → `INSERT … RETURNING *` trả dòng mới; `DomainEventsHandler` trả hàm đẩy; `RealtimeGateway` (+9 unit test); thư viện `@nestjs/websockets`, `@nestjs/platform-socket.io` 11.2.8, `socket.io` 4.8.3, `socket.io-client` 4.8.4 (dev).
- `src/notification` 90/90; `test:e2e` 116/116; `test:infra` notifications + realtime 30/30 (Postgres nhúng); thử phá handler → 4 test realtime đỏ (test có giá trị). Lint, format sạch.

- Máy A (2026-12-01): `pnpm -r test` 7 gói xanh (2662 test, cả `env.bootstrap`); `test:infra` 7 gói xanh (notification 45/45 gồm realtime 10/10; payment 84/84; rental 68/68). Lần đầu notification `storage` đỏ `/health` 503 do R2 chậm > 2 s, chạy lại xanh → tech-debt #31.

- Compose (máy A): 3 vai "⚡ realtime" qua gateway `8080/ws`; đặt lịch xem → chủ trọ nhận 0,7 s; thanh toán giả → người thuê nhận `DEPOSIT_PAID` 0,8 s.
- Walkthrough notification + template cập nhật, dòng `project-knowledge/CLAUDE.md §2.5`; code-review 0 CRITICAL, 0 MAJOR, 2 MINOR.

## Còn lại
- A commit, push, PR vào `develop`; tick T4.4a sau merge; viết ghi chú bàn giao chat (T4.4b).

## Blockers
_không có_
