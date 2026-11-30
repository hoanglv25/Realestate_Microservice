---
task: T4.3 Thử lại, DLQ, kiểm chứng (notification)
updated: 2026-12-01 00:10
percent: 95
---

## Đang làm
- A commit, push, PR vào `develop`.

## Đã xong (phiên này)
- Tick T4.2 (PR #49). Thiết kế `RE.NOTIFICATION` v1.3, `RE.MESSAGING` v1.2; C37 (kiểm payload cách a), C38 (vhost test).
- `payload-rules.ts` + 50 test (đối chiếu schema); test 3 infra; `notification-broker.infra-spec.ts` (test 7, E9).
- vhost `realestate_test`: compose `rabbitmq-init`, `.env.example`, `check-infra`, `setup-infra-env.ts` ×7; tech-debt #30 resolved.
- Máy A: `infra:check` 27/27; `test:infra` 7 gói xanh (notification 35/35); dev 11 = 11; 3 ảnh RabbitMQ UI + log.
- Walkthrough notification cập nhật; code-review 0 CRITICAL, 0 MAJOR.

## Còn lại
- Commit, PR, merge; tick T4.3 sau merge. Giao T4.4b (chat); làm T4.4a.

## Blockers
_không có_
