---
task: T4.1 Binding queue và schema sự kiện trong code
updated: 2026-11-30 15:40
percent: 90
---

## Đang làm
- Bước 5: review thay đổi tài liệu, commit, PR (A duyệt).

## Đã xong (phiên này)
- Lưu trạng thái T2.10 thành `current-task.T2.10.md` (`status: done`, PR #47); khởi tạo T4.1.
- Rà 18 sự kiện ↔ test hợp đồng phía phát: đủ 18/18, không cần viết thêm test.
- A kiểm chứng trên máy: `infra:check` 25/25 OK; `test:infra` identity 206/206, rental 68/68, payment 84/84; `contracts:check` 18 event + 4 spec OK.
- Tick T2.10, T4.1 ở `implementation/progress.md`, thêm hai dòng ghi chú.

## Còn lại
- Commit (`docs(progress)`, `docs(state)`), push nhánh, PR vào `develop`, merge.
- (Tùy A) xóa queue thừa của luồng cũ nếu còn trên RabbitMQ UI; sửa chú thích `'rental.requested'` ở `outbox.service.ts`.

## Blockers
_không có_
