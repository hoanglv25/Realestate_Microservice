---
task: T4.1 Binding queue và schema sự kiện trong code
created: 2026-11-30
status: done
phase: implementation/PHASE-4.md#T4.1
branch: feature/T4.1-event-contracts-check (từ `develop` tại `c4a9ec8`)
---

## Mô tả

Kiểm chứng đường đi sự kiện trước khi notification (T4.2) nghe: (1) mọi sự kiện identity, rental, payment phát ra khớp `contracts/events/` (`expectEventMatchesContract`); (2) RabbitMQ trên máy chạy đúng topology của `infra/rabbitmq/definitions.json` (exchange, queue, `.dlq`, binding). Không viết tính năng mới.

## Thiết kế liên quan

`design/SHARED/RE.MESSAGING/` v1.1 (`API_Spec.md §1` topology, `§3` danh mục 18 sự kiện; `Processing_Flow.md`). ADR-0006, ADR-0012.

## Định giá sơ bộ (task-state-init Bước 1)

- Phụ thuộc: T0.4 — đã tick (2026-11-16).
- Loại thay đổi: kiểm chứng; dự kiến **không sửa code production**, không migration, không đổi `contracts/`.
- Service bị chạm: không (chỉ chạy test identity, rental, payment; `infra:check`).
- Phần người khác sở hữu: không (mọi task giao A, chốt 2026-11-18).

## Rà soát 18 sự kiện (2026-11-30, đọc code `develop` `c4a9ec8`)

Mỗi sự kiện có ít nhất một test `*.infra-spec.ts` lấy **sự kiện thật từ `outbox_events`** rồi gọi `expectEventMatchesContract` ở phía phát:

| Sự kiện | Test phía phát |
|---|---|
| `identity.registered` | identity `auth`, `otp`, `google`, `seed-*` infra-spec |
| `rental.viewing-requested`, `-responded`, `-confirmed`, `-cancelled` | rental `rental.infra-spec.ts` (route 1, viewing test 4–6, 9) |
| `rental.deposit-created` | rental `rental.infra-spec.ts` test 1 |
| `rental.deposit-cancelled`, `rental.deposit-expired` | rental `saga-compensation.infra-spec.ts` (payment 4xx; test 11 E4) |
| `rental.deposit-handed-over`, `-released`, `rental.release-reminder` | rental `deposit-lifecycle.infra-spec.ts` (test 9, 12, 15) |
| `payment.deposited`, `payment.late-payment-credited` | payment `payos-webhook.infra-spec.ts` (test 1, test 6 E5) |
| `payment.refunded`, `-refund-rejected`, `-withdrawal-requested`, `-withdrawal-completed`, `-withdrawal-failed` | payment `payout.infra-spec.ts` (test 3, 4, 11, route 2+6) |

`infra/scripts/check-infra.ps1` §4 đã kiểm exchange, queue + `.dlq`, binding đúng từng routing key so với `definitions.json`. Không thiếu gì cần viết thêm.

## Definition of Done

Kiểm chứng trên máy A (Windows, Docker), nhánh `feature/T4.1-event-contracts-check` tại `c4a9ec8`, 2026-11-30:

- [x] `pnpm infra:check` OK — **25/25 OK**; mục `== RabbitMQ`: exchange `domain.events`, `domain.events.dlx`; queue `notification.events`, `rental.payment-events` và hai `.dlq`; binding `notification.events` = `identity.*,payment.*,rental.*`, `rental.payment-events` = `payment.deposited,payment.refund-rejected,payment.refunded,payment.withdrawal-completed` (sau `up -d --force-recreate rabbitmq-init`)
- [x] `test:infra` identity — **14/14 suite, 206/206 test PASS** (25,6 s). Log `duplicate key ... UQ_users_email_lower` là của test cố ý đăng ký trùng email (409); `MaxListenersExceededWarning` là cảnh báo của bộ test, không phải lỗi
- [x] `test:infra` rental — **5/5 suite, 68/68 test PASS** (21,8 s)
- [x] `test:infra` payment — **5/5 suite, 84/84 test PASS** (20,2 s)
- [x] `pnpm contracts:check` — **18 event OK** (ví dụ hợp lệ; mỗi event có queue nhận: 18 → `notification.events`, 4 `payment.*` → thêm `rental.payment-events`); **4 spec OpenAPI OK**
- [x] Tick T4.1 và T2.10 (PR #47) ở `implementation/progress.md`

## Các bước thực hiện (tổng quan)

- [x] 1. Đọc context, đối chiếu thiết kế `RE.MESSAGING`
- [x] 2. Rà 18 sự kiện ↔ test hợp đồng; kế hoạch (chờ duyệt)
- [x] 3. A chạy kiểm chứng trên máy (Docker): nạp lại topology, `infra:check`, `test:infra` ×3
- [x] 4. Ghi kết quả, tick `progress.md`, commit docs, PR

## Tái sử dụng

Không tạo thành phần mới → không cần Reuse Report.

## Kế hoạch chi tiết

Không sửa code production. Ngoại lệ "làm luôn" của `developer` Bước 2 không áp được vì cần A chạy Docker; trình kế hoạch:

1. `git checkout develop && git pull` rồi `git checkout -b feature/T4.1-event-contracts-check`.
2. Nạp lại topology: `docker compose --env-file .env -f infra/compose/docker-compose.yml --profile dev up -d --force-recreate rabbitmq-init` (hoặc `pnpm infra:up` nếu hạ tầng chưa chạy).
3. `pnpm infra:check` — mục `== RabbitMQ` phải toàn OK. Mở RabbitMQ UI (15672): nếu volume cũ còn queue luồng reservation đã bỏ (`payment.rental-events`, `listing.rental-events`, `listing.indexer`) thì xóa tay (`POST /api/definitions` chỉ thêm, không xóa; `infra:check` không báo queue thừa).
4. `pnpm --filter @realestate/identity test:infra`, `... rental test:infra`, `... payment test:infra`. Identity `test:infra` đồng thời đóng mục còn treo của T2.10 (test 25–27 hạ tầng).
5. `pnpm contracts:check`.
6. Dán output vào mục DoD; tick `progress.md` (T4.1, T2.10); commit `docs(progress): ...` + `docs(state): ...`; PR vào `develop`.

Sửa vặt ngoài phạm vi (không làm nếu A không đồng ý): chú thích ví dụ `'rental.requested'` (luồng cũ) ở `src/messaging/outbox.service.ts` dòng 13 của 6 service → đổi sang `'rental.deposit-created'`; sửa ở template rồi chép (ADR-0014).

## Blockers / Ghi chú

- Docker chỉ có trên máy A (Windows); phiên Claude không chạy được `infra:*`, `test:infra`.
- CI không chạy `test:infra` → bằng chứng duy nhất là output trên máy A (đã ghi ở DoD).
- Không sửa code production, không đổi `contracts/`. Sửa vặt chú thích `'rental.requested'` ở `outbox.service.ts`: chưa làm, chờ A.
- Chưa kiểm queue thừa của luồng cũ trên RabbitMQ UI (`payment.rental-events`, `listing.rental-events`, `listing.indexer`); `infra:check` không báo queue thừa.
