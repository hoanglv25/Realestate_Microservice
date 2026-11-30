---
task: T4.2 notification — consumer, API thông báo
updated: 2026-11-30 23:30
percent: 95
---

## Đang làm
- A commit, push, PR vào `develop`.

## Đã xong (phiên này)
- Thiết kế v1.2, C35, C36, tách T4.4a/T4.4b; scaffold; migration; module thông báo; test unit 29, infra 15 (+ messaging, storage = 28 trên máy A); e2e 116.
- Compose, CI, `.env.example`, README; kiểm chứng compose đầu-cuối 8 loại thông báo khớp kỳ vọng.
- Walkthrough `RE_Notification_Code_Walkthrough.md`; code-review 0 CRITICAL, 0 MAJOR; sửa đếm `createMany`.
- Trang test local `scripts/notification-test-ui/` (exclude khỏi git).

## Còn lại
- Commit, PR, merge; tick T4.2 ở `implementation/progress.md` sau merge.
- Tiếp T4.3 (retry, DLQ, kiểm chứng) hoặc T4.4a (WebSocket).

## Blockers
_không có_
