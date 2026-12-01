# Phase 4 — Bất đồng bộ, notification, chat

| | |
|---|---|
| **Chủ sở hữu / Cập nhật** | hoang.lv — 2026-11-18 |

**Mục tiêu:** mọi sự kiện đi qua outbox → RabbitMQ → consumer chống trùng; thông báo và nhắn tin chạy.

**Hạn:** M2 — 2026-12-04 cho T4.1–T4.3; T4.4: M3 — 2026-12-09 (dời 2026-11-16).

**Điều kiện xong:** tắt notification, đặt cọc vẫn `201`; bật lại thông báo đến đủ.

---

## T4.1 Binding queue và schema trong code

| | |
|---|---|
| **Người làm** | A — tự giao lại khi cần (trước 2026-11-18: C (chuyển từ A 2026-11-16; A duyệt `definitions.json`)) |
| **Thời lượng** | ~3 giờ (ước 2026-11-16) |
| **Hạn** | M2 — 2026-12-04 |
| **Đọc trước** | `design/SHARED/RE.MESSAGING/` |
| **Phụ thuộc** | T0.4 |

**Các bước:** áp `definitions.json` mới lên môi trường mọi người; kiểm mỗi service phát đúng `eventType` và payload (`expectEventMatchesContract`).

**DoD:** `infra:check` OK; test hợp đồng sự kiện của identity, rental, payment pass.

---

## T4.2 notification: consumer, API thông báo

| | |
|---|---|
| **Người làm** | A |
| **Thời lượng** | ~8 giờ (ước 2026-11-16) |
| **Hạn** | M2 — 2026-12-04 |
| **Mã WBS** | E6-1, E6-2, E6-3 |
| **Đọc trước** | `design/NOTIFICATION/RE.NOTIFICATION/` |
| **Phụ thuộc** | T4.1 |

**Các bước:**

1. Service từ template, cổng 3005, `notification_db`, queue `notification.events`.
2. `message-templates.ts` + test cho mọi `eventType`.
3. `DomainEventsHandler`, `NotificationService`, 2 route.

**DoD:** Test 1–2, 4–6 ở `RE.NOTIFICATION/Component_Class_Design.md §3` pass.

---

## T4.3 Thử lại, DLQ, kiểm chứng

| | |
|---|---|
| **Người làm** | A |
| **Thời lượng** | ~5 giờ (ước 2026-11-16) |
| **Hạn** | M2 — 2026-12-04 |
| **Mã WBS** | E6-4 |
| **Phụ thuộc** | T4.2 |

**Kiểm chứng:**

```powershell
docker compose ... stop notification
# đặt cọc, thanh toán: vẫn 201, đơn PAID
docker compose ... start notification
# thông báo đến đủ
# RabbitMQ UI: publish message hỏng vào notification.events → notification.events.dlq
```

**DoD:** Test 3, 7 pass; ảnh chụp DLQ cho báo cáo.

---

## T4.4a Đẩy thông báo thời gian thực (WebSocket)

| | |
|---|---|
| **Người làm** | A (C35, chốt 2026-11-30) |
| **Thời lượng** | ~5 giờ (ước 2026-11-30) |
| **Hạn** | M3 — 2026-12-09; làm ngay sau T4.2 |
| **Đọc trước** | `design/NOTIFICATION/RE.NOTIFICATION/` §3, `design/NOTIFICATION/RE.CHAT/API_Spec.md §3`, `RE.GATEWAY §6` |
| **Phụ thuộc** | T4.2, T1.2 (chuyển tiếp `/ws`) |

**Các bước:** móc sau commit cho `EventConsumer` (sửa `_template-nest`, chép sang 6 service, ADR-0014); cài `@nestjs/websockets`, `@nestjs/platform-socket.io` (`architecture.md §5`); `RealtimeGateway` (`path /ws`, xác thực `auth.token`, phòng `user:<id>`, `role:ADMIN`, **chỉ transport `websocket`, không CORS** — C39); consumer đẩy `notification` sau commit.

**DoD:** kết nối qua gateway `8080/ws` có token nhận sự kiện `notification` sau khi đặt cọc; token sai bị ngắt; đẩy hỏng chỉ log `warn`.

---

## T4.4b Chat

| | |
|---|---|
| **Người làm** | Người được A giao (đang làm, 2026-11-30) |
| **Thời lượng** | ~8 giờ (ước 2026-11-16, phần chat) |
| **Hạn** | M3 — 2026-12-09; quá hạn thì cắt (mục 1 ở `README.md §6`) |
| **Đọc trước** | `design/NOTIFICATION/RE.CHAT/` |
| **Phụ thuộc** | T4.2 (service), T4.4a (`RealtimeGateway`) |

**Các bước:** `src/chat/` trong `services/notification`; migration riêng (`conversations`, `conversation_participants`, `messages`, `user_snapshots`); `ConversationService`, `MessageService`; 4 route; đẩy `message` qua `RealtimeGateway`. `user_snapshots` ghi từ `identity.registered` qua `DomainEventsHandler` (C36).

**DoD:** Test 1–5 ở `RE.CHAT/Component_Class_Design.md §3` pass. Có thể cắt (`README.md §6`).

### Bàn giao (A, 2026-12-01, sau khi T4.4a merge — PR #51)

Đọc trước khi code: `design/NOTIFICATION/RE.CHAT/` (v1.2), `guides/RE_Notification_Code_Walkthrough.md` (§1 "Đẩy tức thì", §4), `standards/coding-convention.md`. Làm theo quy trình repo: `/cf-task T4.4b` → `task-state-init` → kế hoạch trong `current-task.md` → TDD → walkthrough → `code-review` → PR vào `develop`.

| Việc | Cách làm | Không làm |
|---|---|---|
| Chỗ đặt code | `services/notification/src/chat/` (module, controller, service, entity, dto, errors riêng); thêm `ChatModule` vào `app.module.ts` cạnh `NotificationModule` (một dòng) | Sửa `src/notification/` ngoài các điểm nối dưới đây; sửa `src/messaging`, `src/common` (thuộc template, ADR-0014) |
| Migration | Một file mốc lớn hơn `1737000000000`, ví dụ `1738000000000-create-chat.ts`: `conversations`, `conversation_participants`, `messages`, `user_snapshots` theo DDL `RE.CHAT/API_Spec.md §4` | Sửa migration `1737…` đã merge |
| Đẩy tin realtime | Inject `RealtimeGateway` (đã export từ `NotificationModule`): `emitToRoom('conversation:<id>', 'message', dto)`. Gọi **sau khi transaction ghi tin đã commit** (route 4 là request HTTP: commit xong rồi mới emit) | Emit trong transaction; thêm `@SubscribeMessage` (gửi tin chỉ qua REST, `RE.CHAT §3`) |
| Phòng nhận tin nhắn | `RE.CHAT §3` ghi phòng `conversation:<id>`, nhưng `RealtimeGateway` (T4.4a) chỉ join `user:<id>` (+ `role:ADMIN`). **Chờ A chốt C40** (`van-de-can-quyet-dinh.md`; đề xuất (a): emit `message` tới `user:<id>` của từng người tham gia, không sửa gateway). Phần ghi tin, route, `user_snapshots` không phụ thuộc C40 — làm trước | Tự sửa `handleConnection` hoặc thêm `join` từ client khi C40 chưa chốt |
| `user_snapshots` | Ghi từ `identity.registered`: gọi thêm trong `DomainEventsHandler.onEvent` (cùng `manager`), ví dụ `if (event.eventType === 'identity.registered') await this.chatSnapshots.upsert(manager, event.payload)` (C36). `onEvent` vẫn trả `AfterCommit` của thông báo như cũ | Đăng ký handler thứ hai cho `identity.registered` (`EventHandlerRegistry` ném lỗi khi trùng) |
| Xác thực | REST: `JwtAuthGuard` toàn cục đã có; WebSocket: token đã kiểm ở bắt tay | Tự kiểm JWT lại |
| Test | Unit cạnh file (TDD playbook bật); `test/chat.infra-spec.ts` theo mẫu `test/realtime.infra-spec.ts` (Postgres thật, `socket.io-client`); test 1–5 của `RE.CHAT §3` | Dùng DB dev; chạy `test:infra` khi chưa `pnpm infra:up` |
| Git | Nhánh `feature/T4.4b-chat` từ `develop`; `git fetch` + rebase `origin/develop` mỗi ngày; commit `type(scope): … (T4.4b)`, không dòng ghi công AI (`git-workflow.md`) | Commit thẳng `develop`; sửa file ngoài phạm vi task (`implementation/README.md §2`) |

Vướng hợp đồng (`RealtimeGateway`, `DomainEventsHandler`) hoặc thiết kế lệch → hỏi A trước khi sửa.

> T4.4 cũ "Chat và WebSocket" (A, ~10 giờ) tách thành T4.4a, T4.4b ngày 2026-11-30 (C35).
