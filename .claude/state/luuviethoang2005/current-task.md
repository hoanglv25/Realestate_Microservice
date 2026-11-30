---
task: T4.2 notification — consumer, API thông báo
created: 2026-11-30
status: done
phase: implementation/PHASE-4.md#T4.2
branch: feature/T4.2-notification (từ `develop` tại `68ba890`)
---

## Mô tả

Tạo service thứ 6 `notification` (cổng 3005, `notification_db`) từ `_template-nest`; nghe queue `notification.events` (18 loại sự kiện), dựng thông báo bằng `message-templates.ts`, ghi `notifications` cùng transaction với `processed_events`; 2 route công khai: danh sách, đánh dấu đã đọc. Đẩy WebSocket, retry/DLQ kiểm chứng, chat không thuộc task này.

## Thiết kế liên quan

`design/NOTIFICATION/RE.NOTIFICATION/` v1.1 (`API_Spec.md` §1 route, §2 bảng người nhận, §4 mã lỗi, §5 biến, §6 DDL; `Component_Class_Design.md` §1 cấu trúc, §3 test 1–7; `Processing_Flow.md` §3 số truy vấn). `design/SHARED/RE.MESSAGING/`. Gateway đã có route `/api/v1/notifications/*` → `notification` (`routes.ts` dòng 74).

## Định giá sơ bộ

- Phụ thuộc: T4.1 — tick 2026-11-30 (PR #48).
- Loại: service mới (skill `service-scaffold`), migration mới, không đổi `contracts/` (chỉ nghe), không API nội bộ.
- Chạm: `services/notification/` (mới), `infra/compose/docker-compose.yml`, `.github/workflows/ci.yml`, `project-structure.md`, thiết kế `RE.NOTIFICATION` (v1.2), `van-de-can-quyet-dinh.md`.
- Playbook: `tdd` bật (`warn`) → RED → GREEN → REFACTOR cho logic nghiệp vụ.

## Definition of Done

Bản sao Linux (2026-11-30; Postgres 17 nhúng thay compose, không RabbitMQ — sự kiện giao thẳng `EventConsumer.handle`):

- [x] Test 1 — `message-templates.spec.ts` 24/24 (18 loại sự kiện từ `contracts/events/examples`, người nhận, `type`, `deepLink`, VND, payload thiếu → `NonRetryableEventError`)
- [x] Test 2, 4, 5, 6 — `notifications.infra-spec.ts` 15/15 (giao trùng, hai người nhận, ADMIN theo vai trò, lớp chống trùng thứ hai, 404 không lộ, đánh dấu hai lần, phân trang, `unread`, số truy vấn: consumer 2, danh sách ≤ 2, đánh dấu 1/2) — **chờ A chạy lại trên hạ tầng thật**
- [x] `test` notification 178/181 (3 fail = `env.bootstrap.spec.ts`, lỗi môi trường bản sao Linux, giống template — tech-debt #18); `test:e2e` 116/116; `build` OK
- [x] ESLint `services/notification` sạch; `pnpm lint` chỉ lỗi ở 3 file công cụ local đã exclude khỏi git (`.claude/logs/`, `scripts/*-test-ui/`); `format:check` sạch trừ `scripts/e2e-test-ui/` (exclude); `contracts:check` 18 event + 4 spec OK
- [x] `notification` trong CI (ma trận `test`) và compose profile `apps` (YAML hợp lệ)
- [x] A (máy thật): `pnpm install` OK; `migration:run` 2 migration; `test:infra` **3/3 suite, 28/28**
- [x] A: compose `re-notification` log "Bắt đầu nhận event" 18 loại; trang `scripts/notification-test-ui/` (local) chạy lịch xem → đặt cọc → thanh toán giả → bàn giao → nhận phòng → lệnh rút; DB: `VIEWING_REQUESTED` 3, `VIEWING_RESPONDED` 1, `VIEWING_CANCELLED` 1, `DEPOSIT_CREATED` 1, `DEPOSIT_PAID` 1, `DEPOSIT_HANDED_OVER` 1, `DEPOSIT_RELEASED` 2, `WITHDRAWAL_REQUESTED` 1 (ADMIN), 3 đã đọc — khớp kỳ vọng. `WELCOME` kiểm ở test 1 + infra (đăng ký thật cần OTP email)
- [x] Walkthrough `guides/RE_Notification_Code_Walkthrough.md` (148 dòng, 8 câu vấn đáp) + dòng ở `project-knowledge/CLAUDE.md §2.5`

## Các bước thực hiện (tổng quan)

- [x] 1. Đọc context, đối chiếu thiết kế
- [x] 2. Quét tái sử dụng + kế hoạch chi tiết (chờ duyệt)
- [x] 3. Sửa thiết kế v1.2 (`RE.NOTIFICATION` v1.2, C35, C36, `PHASE-4.md` T4.4a/T4.4b) trước code
- [x] 4. Scaffold service, migration
- [x] 5. Code + test theo TDD (RED message-templates → GREEN; RED infra `ignored` → GREEN)
- [x] 6. Nối compose, CI; A chạy `test:infra` và kiểm chứng compose
- [x] 7. Walkthrough, `code-review` 5 chiều · [ ] commit, PR (A)

## Tái sử dụng

> Quét 2026-11-30 · Nguồn: `services/_template-nest/src`, `services/_template-nest/test/helpers`, `services/rental/src` (đối chiếu), `contracts/events/` · Cách tra: grep tên lớp/hàm dưới đây · Vùng mù: `services/notification/` (chưa tồn tại — sẽ là bản chép template)

| Thành phần cần | Nhóm | Vị trí đã có |
|---|---|---|
| Phân trang query, kết quả | DÙNG LẠI | `common/response/page-query.dto.ts` (`PageQueryDto`), `common/response/response-meta.ts` (`Paginated`) |
| Người gọi, vai trò | DÙNG LẠI | `common/auth/current-user.decorator.ts`, `roles.decorator.ts`, `authenticated-user.ts` (`AuthUser.role`) |
| Envelope Swagger | DÙNG LẠI | `common/response/api-envelope.decorator.ts` |
| Kiểm `:id` UUID | DÙNG LẠI | `common/errors/uuid-param.pipe.ts` (`createUuidParamPipe`) |
| Lỗi nghiệp vụ | DÙNG LẠI khung | `common/errors/app.exception.ts`; mã riêng VIẾT MỚI `notification/errors/notification.errors.ts` (như `rental.errors.ts`) |
| Đăng ký handler, lỗi không thử lại, phong bì | DÙNG LẠI | `messaging/event-handler.registry.ts`, `messaging/domain-event.ts`, `messaging/event.consumer.ts` |
| Migration `outbox_events`, `processed_events` | DÙNG LẠI | `database/migrations/1730000000001-create-messaging-tables.ts` (chép theo template) |
| Ví dụ payload 18 sự kiện cho test | DÙNG LẠI | `contracts/events/examples/*.v1.json` |
| Cờ bật module | MỞ RỘNG (trong service) | `config/feature-flags.ts` thêm `isNotificationEnabled` (như `isRentalEnabled` của rental) |
| Định dạng tiền VND trong nội dung | VIẾT MỚI (cục bộ `message-templates.ts`) | Không có sẵn (grep `formatVnd`, `vi-VN`, `Intl.NumberFormat`: 0 kết quả); dùng một lần → không đưa vào template |
| Đẩy sau commit cho handler | KHÔNG LÀM ở T4.2 | Template chưa có hook sau commit (`EventHandler` trả `Promise<void>`) → xem Q1 |

## Kế hoạch chi tiết

**A trả lời 2026-11-30:** Q1 → ban đầu "để T4.4", **đổi sang phương án (b)**: T4.2 không đẩy; A làm T4.4a (WebSocket thông báo) ngay sau T4.2, chat dùng lại (C35). Q2 → dùng bảng `deepLink` đề xuất. Q3 → "phần chat hiện tại đã có người khác làm": T4.2 không làm `user_snapshots`; cần biết người làm chat và nơi code (chat thuộc service `notification` theo `RE.CHAT`) để tránh hai người cùng dựng service. **A duyệt kế hoạch 2026-11-30** (bắt đầu code).

**Câu hỏi gốc (ghi `van-de-can-quyet-dinh.md` C35, C36 khi duyệt):**

- **Q1 — Đẩy WebSocket.** Thiết kế §2–§3: đẩy tới `user:<id>` sau commit. Cần (a) hook sau commit trong `EventConsumer` của template (ADR-0014, sửa 6 service), (b) `RealtimeGateway` Socket.IO dùng chung với chat. PHASE-4: `RealtimeGateway` thuộc T4.4. Đề xuất: **T4.2 không đẩy**, client tải qua route 1; T4.4 làm gateway + hook. Nếu cắt T4.4 thì ghi hạn chế "thông báo không thời gian thực".
- **Q2 — `deepLink` từng loại.** Thiết kế chỉ có ví dụ `/deposits/:id`. Đề xuất: `WELCOME` → `/account`; `VIEWING_*` → `/viewings/:viewingId`; mọi loại đơn của người thuê/chủ trọ → `/deposits/:depositId`; `LATE_PAYMENT` (admin) → `/admin/refund-requests`; `WITHDRAWAL_REQUESTED` (admin) → `/admin/withdrawals/:withdrawalId`; `WITHDRAWAL_COMPLETED`, `_FAILED` → `/withdrawals`. Ghi vào `API_Spec.md §2` (v1.2, MINOR, `CHANGELOG.md`).
- **Q3 — `user_snapshots`.** §2 ghi `identity.registered` còn ghi bản chụp cho chat (`RE.CHAT §4`). Đề xuất: để T4.4 (chat) — T4.2 chỉ tạo `WELCOME`.

**Bước con (sau khi A duyệt):**

1. Thiết kế `RE.NOTIFICATION` v1.2 (Q1–Q3) + `CHANGELOG.md`; `van-de-can-quyet-dinh.md` C35 (Q1), C36 (Q2, Q3).
2. Scaffold theo `services/_template-nest/README.md §1` (A chạy robocopy trên Windows, hoặc Claude chép bằng `cp -r` loại `node_modules`, `dist`, `.env`, `openapi.json`): đổi tên `@realestate/notification`, `SERVICE_NAME=notification`, `PORT=3005`, Dockerfile; xóa module mẫu. Kiểm `build`, `test`, `test:e2e` xanh.
3. Migration `1737000000000-create-notifications.ts` đúng DDL §6 (bảng, CHECK, `UNIQUE (source_event_id, user_id)`, index một phần `uq_notifications_role_event`, `ix_notifications_role`, `ix_notifications_user`, `ix_notifications_unread`).
4. `src/notification/` theo `Component_Class_Design.md §1` (bỏ `realtime/` theo Q1): `notification.module.ts`, `entities/notification.entity.ts`, `errors/notification.errors.ts` (`NOTIFICATION_NOT_FOUND` 404), `dto/notification.dto.ts`, `dto/list-notifications.query.ts` (`PageQueryDto` + `unread`), `controllers/notifications.controller.ts`, `services/notification.service.ts`, `events/message-templates.ts`, `events/domain-events.handler.ts`; `config/feature-flags.ts` (`isNotificationEnabled` = DB + messaging); `.env.example` service (`DATABASE_URL`, `RABBITMQ_URL`, `RABBITMQ_QUEUE=notification.events`, JWT).
5. TDD (mỗi hành vi RED → GREEN → REFACTOR):
   - `test` — `message-templates.spec.ts` (test 1): 18 `eventType`, payload lấy từ `contracts/events/examples`; người nhận đúng bảng §2 (`viewing-cancelled` theo `reason`; `deposit-released` 2 người; `late-payment-credited` tenant + `ADMIN`; `withdrawal-requested` chỉ `ADMIN`), `type`, `data.deepLink`, không thiếu loại nào. `notification.service.spec.ts`, `domain-events.handler.spec.ts` (đăng ký đủ 18 handler).
   - `test:infra` — `notifications.infra-spec.ts`: test 2 (giao 2 lần qua `EventConsumer.handle` → 1 dòng mỗi người nhận; role `ADMIN` chống trùng bằng index một phần); test 4 (A đánh dấu của B → 404); test 5 (đánh dấu 2 lần → 200, `read_at` không đổi); test 6 (chỉ của người gọi, phân trang, mới nhất trước, `unread=true`, `ADMIN` thấy thêm thông báo vai trò); đếm số truy vấn.
6. Nối: `infra/compose/docker-compose.yml` thêm `notification` (profile `apps`, không publish cổng, `DATABASE_URL` user riêng, `RABBITMQ_QUEUE=notification.events`, khóa JWT công khai); `.github/workflows/ci.yml` thêm `notification` vào ma trận; `project-structure.md`.
7. Kiểm chứng: lint, format, build, contracts; A chạy `test:infra` và compose (purge queue trước — tech-debt #30).
8. Walkthrough, `code-review` 5 chiều, PR.

**Số truy vấn (ngưỡng 6, `non-functional-standards.md §1`):** danh sách 2 (`count` + `data`); đánh dấu 1 (`UPDATE … WHERE id AND (user_id = me OR (recipient_role='ADMIN' AND me là ADMIN)) AND read_at IS NULL RETURNING`), +1 `SELECT` khi 0 dòng (đã đọc → 200, không có → 404); consumer 2 (`processed_events` + một `INSERT` nhiều dòng).

**Ngoài phạm vi:** WebSocket (Q1), `user_snapshots` (Q3), kiểm schema payload → DLQ (test 3) và notification dừng/bật lại (test 7) thuộc T4.3; email (X3).

## Blockers / Ghi chú

- Q1, Q2 chốt. Q3 (A, 2026-11-30): chat do người khác làm, **trong service `notification`** (`src/chat/`, theo `RE.CHAT/Component_Class_Design.md §1`). Phân ranh: T4.2 sở hữu scaffold service, `src/notification/`, migration `notifications`, compose, CI; người làm chat tạo nhánh **sau khi T4.2 merge**, thêm `src/chat/`, migration riêng (`conversations`, `conversation_participants`, `messages`, `user_snapshots`), `realtime/` (T4.4).
- Điểm va chạm cần chốt khi làm chat: `EventHandlerRegistry.on()` ném lỗi nếu hai handler cùng `eventType` → notification (`WELCOME`) và chat (`user_snapshots`) không thể cùng đăng ký `identity.registered`. Hướng: chat ghi bản chụp qua một service được `DomainEventsHandler` gọi trong cùng handler, hoặc sửa template cho phép nhiều handler (ADR-0014). T4.2 giữ handler `identity.registered` trong `DomainEventsHandler`, không làm bản chụp.
- A duyệt kế hoạch 2026-11-30.
- Tech-debt #30: purge `notification.events` trước mỗi lần kiểm chứng.
- Code review 5 chiều (2026-11-30): **0 CRITICAL, 0 MAJOR, 2 MINOR**. Security: truy vấn có tham số, lọc theo `sub`/vai trò, 404 không lộ, không secret/log nhạy cảm. Performance: consumer 2, danh sách ≤ 2, đánh dấu 1–2 (ngưỡng 4/6), index khớp truy vấn. Correctness: khớp `RE.NOTIFICATION` v1.2, BR-19, US07; transaction không gọi HTTP. Style: đúng cây `Component_Class_Design.md §1`. Reuse: có Reuse Report; không import chéo service. Đã sửa trong review: `createMany` đếm bằng `result.raw` (dòng `RETURNING`) thay `identifiers` + test infra (15/15, unit 29/29 sau sửa). MINOR giữ: `toBoolean` trùng listing (2 nơi); nội dung chung chung vì payload không có tên tin.
- Sau sửa `createMany`, A nên chạy lại `pnpm --filter @realestate/notification test:infra` trước khi push (bản sao Linux đã xanh).
